---
id: gap-routine-semantic-dedup-scan-fail-stderr-exit-x3
title: "semantic-dedup-scan: Three copies of the same program-prefixed stderr
  message plus process.exit(code) helper, while gate-script-base.ts already
  exports makeCliFail(prefix, asJson) "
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
Three copies of the same program-prefixed stderr message plus process.exit(code) helper, while gate-script-base.ts already exports makeCliFail(prefix, asJson) for exactly this.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798717507069` · ts `2026-12-31T11:45:07.069Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|fail-stderr-exit-x3`
- 观测符号：`fail`、`makeCliFail`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:1195`
- `plugin/scripts/archguard-runner.ts:201`
- `plugin/scripts/obligation-ledger.ts:377`
- `plugin/scripts/resolve-quay-cli.ts:518`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge - bind the three call sites to makeCliFail.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|fail-stderr-exit-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T11:45:07.069Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `fail-stderr-exit-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## Evidence
处置 = 修掉（bind 到既有共享 helper），并把该形状做成 ratchet，使其不再复发。

复核：`.quay/routine-findings.jsonl` 第 5685 行确有该记录（`findingId:fail-stderr-exit-x3`、
`verdict:real-duplication`、`dupKind:same-symbol-multi-file`），其 `files[]` 点名的四处逐条属实。
按硬规则 5b（缺陷成簇、兄弟实例常在同一载体）对 `plugin/scripts/*.ts` 做同形扫描：形状
「function … { process.stderr.write(『<program>: ${param}』+ 换行); process.exit(…) }」命中 **4** 处 /
3 文件 —— 即 finding 的三个 `fail`，加 archguard-runner 同一文件里的 `usage`（同前缀、同形状，
finding 只点了 `fail` 那一行）。四处全部改掉。

改动（4 文件）：
- `plugin/scripts/gate-script-base.ts` — `makeCliFail(prefix, asJson, exitCode = 2)`：新增可选第三参，
  默认 2 保持 wave-1（per-task-suite-record / pre-verified-round-record）的 `return fail(...)` 契约不变；
  返回该 exitCode，退出与否仍由调用方决定（`process.exit(cliFail(msg))` 保住 `never` 收窄）。
- `plugin/scripts/archguard-runner.ts` — `fail`（exit 1）/`usage`（exit 2，消息后仍打印 USAGE_TEXT）
  各自改为 `makeCliFail("archguard-runner", false, 1|2)`。
- `plugin/scripts/obligation-ledger.ts` — `fail` 改为 `makeCliFail("obligation-ledger", false)`（exit 2）。
- `plugin/scripts/resolve-quay-cli.ts` — `fail(message, code)` 改为
  `process.exit(makeCliFail("resolve-quay-cli", false, code)(message))`（code 逐调用点）。

行为等价（可核读数，不是「应该等价」）：同一失败调用分别在主检出（改前）与本 worktree（改后）跑，
比对 stdout + stderr + exit code，三脚本逐字节相同 —— `archguard-runner --bogus-flag-xyz`（exit 2）、
`obligation-ledger --bogus-flag-xyz`（exit 2）、`obligation-ledger --report`（走 `fail` 前缀路径：
stderr = `obligation-ledger: --report requires --round <N> (positive integer)`，exit 2）、
`resolve-quay-cli --bogus-flag-xyz`（exit 64，含整段 USAGE 文本）。⇒ 前缀文本与 1/2/64 三个不同
退出码都没变。

防复发（产物，不是提醒）：`plugin/test/gate-script-base.test.mjs` 新增 5 个用例 ——
① 谓词对 4 段改前原文逐条命中（防空转：谓词若被改窄，这条先红）；② 四个不同契约的近邻必须不命中
（suite-evidence-report 的 `fail` 是 return 2 + 附 USAGE、select-tests 的 warning、worker-driver 的
带 stack 日志、makeCliFail 自身的参数化前缀）；③ `plugin/scripts` 全域该形状声明数为 0；④ 三个 carrier
各自 import 且**调用** `makeCliFail`（extracted ≠ deleted）；⑤ `exitCode` 默认 2、其余逐字返回（含
`--json` 分支）。谓词边界写在测试注释里（扁平函数体内；包一层嵌套块的变体不匹配），不假装全覆盖。

判据实跑：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-fail-stderr-exit-x3
--allow-thin` ⇒ exit 0，`ℹ tests 187 / pass 187 / fail 0`（含上面 5 个新用例，以及
gate-script-base / obligation-ledger / archguard-structural-gate-fan-in 等受影响的既有用例）。
前置：worktree 先按 fan-in 同一入口 `ensurePrebuiltDist` 产出 `packages/*/dist`（否则
`PREBUILT_DIST_MISSING` exit 3 = 未评估，而首次运行正是这个读数）。

DoD 第 2 条：本任务由派发链执行（worker worktree 内实现 + 提交），例程只负责立案，未代跑。

该轴仍暗，理由：本任务只把四处内联的 CLI 失败上报改为调用既有共享 helper（无新模块、无新增跨包依赖、不改变依赖图结构），L_D/L_G 轴对这种体内改写无新增信号。

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/archguard-runner.ts`
- `plugin/scripts/obligation-ledger.ts`
- `plugin/scripts/resolve-quay-cli.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-fail-stderr-exit-x3.md`