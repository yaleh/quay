---
id: gap-routine-semantic-dedup-scan-cli-handler-scaffold-copied
title: "semantic-dedup-scan: Identical stdout/stderr/exitCode scaffold around
  runX(flags, resolveRoot(flags.root)); the same block recurs in
  cli/driver.ts:180/191/235 and cli/report.ts:478"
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
Identical stdout/stderr/exitCode scaffold around runX(flags, resolveRoot(flags.root)); the same block recurs in cli/driver.ts:180/191/235 and cli/report.ts:478 and cli/shared.ts exports no run-result emitter.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797678836105` · ts `2026-12-19T11:13:56.105Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|cli-handler-scaffold-copied`
- 观测符号：`handleLanes`、`handleLiveState`
- 涉及文件：
- `packages/quay/src/cli/lanes.ts:153`
- `packages/quay/src/cli/live-state.ts:68`
- `packages/quay/src/cli/driver.ts:180`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|cli-handler-scaffold-copied` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:13:56.105Z

## Disposition

处置 = **修掉（extract）**，不是「已注意到」。

- **复核（硬规则 12b：先查历史）**：同一 concept 在 `.quay/routine-findings.jsonl` 里此前已出现过两轮——
  `semantic-dedup-scan|cli-emit-adapter-six`（2026-12-15，~6 处，从未立案）与
  `semantic-dedup-scan|cli-handler-print`（2026-12-17，被 rate cap 拒，`matchedKey symbols:handlelanes,handlelivestate`）。
  所以本轮按「全部副本」处置，⛔ 不只修 finding 点名的三个文件。
- **落地**：`packages/quay/src/cli/shared.ts` 新增 `emitRunResult(result, { stdout?, errors?, raw? })`；
  九处逐字相同的收尾改调它——
  `cli/lanes.ts`（handleLanes）、`cli/live-state.ts`（handleLiveState）、`cli/suite.ts`（handleSuite）、
  `cli/driver.ts` ×3（log / live / status --all）、`cli/report.ts` ×3（plan / run / preview）；
  另加 `cli/driver.ts` 的 kernel 委派段（stdout 装饰 + `stderr` 原样 + `reason`）也走同一 emitter。
- **字段名显式，不猜**：`errors` 与 `raw` 分开——`reason` / `error` 各带一个 `\n`（逐字同旧代码），
  `stderr` 原样写（旧代码 `process.stderr.write(r.stderr)` 不加换行）。⛔ 不用 `??` 串字段：
  “生产者不再携带 `reason`”必须读作“没有要打印的”，不能被另一个字段悄悄满足（硬规则 3b）。
- **可证伪产物**：`packages/quay/test/cli-run-result-emitter.test.mjs` 按位置（`buildNonCodeMask`）扫
  `packages/quay/src` 下全部 `.ts`，断言 scaffold 命中 **0**（且旧载体仍调 `emitRunResult(`，⛔ 不能靠删掉
  写入达标）；配 takeable-false（合成旧 body 命中 1，两种拼法）、注释/字符串位置不计、surface 读不懂 =
  `evaluated:false` 三臂，外加 emitter 的字节行为四臂。
- **未并入的两处**（形态不同，不属本 finding 的 `byte-identical-body`）：`cli/manager.ts:63` 是
  `r.status` 返回值 + 无 `exitCode` 字段（由调用方赋）；`fan-in/ff-merge.ts:1411` 是 `+ "\n"` 变体且赋
  `r.code`。二者保留原样并已在此说明，⛔ 不是漏改。

## Dark-axis（ADR-007）

- L_D import-graph（本任务树，`plugin/scripts/import-graph-check.ts . --json`，exit 0）: files=736, edges=2336, valueSccs=0, typeSccs=0, reverseEdges=0

读法：这是 develop(11e872951) + 本任务提交的树上的实测读数（2026-12-19）。本改动只把同目录 `cli/*.ts`
的收尾改为 import `cli/shared.ts`，⛔ 不新增跨包 / 跨 scope 边，所以 valueSccs / typeSccs / reverseEdges
全为 0 是预期值、且它就是基线值（`plugin/import-graph-baseline.json` 三键同为 0，verdict.baselineRaised=[]）。
L_G / L_S 本轮**未取**（未跑 archguard analyze）——⛔ 不以 prose 里提到轴名冒充读数。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `cli-handler-scaffold-copied`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797678836105`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/shared.ts`
- `packages/quay/src/cli/lanes.ts`
- `packages/quay/src/cli/live-state.ts`
- `packages/quay/src/cli/suite.ts`
- `packages/quay/src/cli/driver.ts`
- `packages/quay/src/cli/report.ts`
- `packages/quay/test/cli-run-result-emitter.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-cli-handler-scaffold-copied.md`