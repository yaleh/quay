---
id: gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5
title: "semantic-dedup-scan: All five already delegate to baseParseArgs, but the
  help/usage-error/timeout prelude around it is hand-copied and has drifted: 120
  vs 180 timeout defaults, Par"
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
All five already delegate to baseParseArgs, but the help/usage-error/timeout prelude around it is hand-copied and has drifted: 120 vs 180 timeout defaults, ParseExit throw vs process.exit, and agy-compat omits the greater-than-zero timeout guard.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|probe-parseargs-prelude-x5`
- 观测符号：`parseArgs`
- 涉及文件：
- `plugin/scripts/codebuddy-compat-probe.ts:189`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:186`
- `plugin/scripts/codebuddy-skill-delivery-probe.ts:186`
- `plugin/scripts/agy-compat-probe.ts:154`
- `plugin/scripts/agy-mcp-path-probe.ts:131`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge the prelude into one probe-args helper layered on baseParseArgs

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|probe-parseargs-prelude-x5` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `probe-parseargs-prelude-x5`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

- 复核（修复前，工作树基线 `3f9c1ae8f` 的五份源码）确认 finding 逐条成立：四个 `process.exit(0)` vs 一个 `throw new ParseExit(0)`；usage-error 四个 `process.exit(2)` vs `ParseExit(2)`；timeout 默认 120×4 / 180×1；`agy-compat-probe.ts` 与 `agy-mcp-path-probe.ts` 完全没有 `Number.isFinite(timeoutSec) || timeoutSec <= 0` 守卫（`--timeout 0` / `--timeout abc` 以 0 / NaN 进 `timeoutMs` 仍然继续跑）。
- 修复：新增 `plugin/scripts/probe-args-prelude.ts`（唯一实现，layered on `gate-script-base.parseArgs`），五个 probe 只保留各自的 flag 表、默认值（120 / 180）与 exit sink（`process.exit` / `throwProbeParseExit`）；agy 两 probe 因此获得正数守卫。`plugin/test/gate-script-base-adoption.test.mjs` 的 family-wide 位置闸新增 `PRELUDE_CALL` 这一条「经共享前置委托」的路径（与既有 `TEMPLATE_CALL` 同形；自带 prelude / 手抄 token 循环仍然报红，未被放宽）。
- 判据实跑（本工作树，全部命令见 commit 记录）：
  - `node --no-warnings --test --experimental-strip-types plugin/test/probe-args-prelude.test.mjs plugin/test/gate-script-base-adoption.test.mjs` → 38 pass / 0 fail（含五个真实载体的 `--help` / 未知旗标 / `--timeout 0|abc` 三条臂 + anti-drift 位置检查）。
  - negative control（硬规则 4 推论三）：向 `agy-compat-probe.ts` 注入一条本地 `Number.isFinite(timeoutSec)` 守卫后 anti-drift 臂报红（fail 1），恢复后复绿（8 pass / 0 fail）。
  - `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5 --allow-thin` → EXIT=0，346 tests pass / 0 fail，选中集合含 `plugin/test/probe-args-prelude.test.mjs`。
  - `worker-driver.ts --verify-run ...` → `exitCode:0, classification:"green", mustFix:[]`；`--verify-rerun` → `state:"not-evaluated", reason:"verify-state-missing", fellBackToScopedGate:true`，回退跑的 scoped 门 `exitCode:0`。
  - `registry-bare-filename-scan.ts --check` → PASS（dead set after=15，本 delta 无新增裸文件名引用）。
  - `anti-drift-touches-check.ts --task ... --merge-target develop` → `ANTI-DRIFT OK`（9 actual files，全部在 Touches 内）。
  - `capability-catalog.sh` → 499 scripts / 499 declared / 0 unclassified。
- ADR-007 结构轴（archguard MCP 在**本工作树**对 `plugin/scripts` 的真实 `analyze`，scope 生成于 `2026-12-23T13:29:02.490Z`，head `c3d58ab41973`，evaluated=true）：
- L_G archguard: cycles=0, maxScc=1, evaluated=true, crossScope=not-evaluated
- L_D archguard: d_int=315, entityCount=6237, d_int_norm=0.0505, evaluated=true
  - ⛔ `crossScope` 独立取 `not-evaluated`：`plugin/scripts` ↔ `packages/*/src` 的跨 scope 边结构上不进入任何一次单 scope 分析，属未测而非测得 0。
- 处置结论：finding 所述「同一 prelude 五份手抄且已漂移」已**修掉**，不是「已注意到」——现在只有 `probe-args-prelude.ts` 一个实现，probe 侧由 anti-drift 位置检查 + 五个真实载体的 spawn 臂固定，任何一份本地 prelude 再出现即红。
- ⛔ 探针只立案不执行：`.quay/routine-findings.jsonl` 的 routine 只写了 finding 记录；复核与修复由派发链的 worker 在工作树完成，例程没有代跑修复。

## Touches
- `plugin/scripts/codebuddy-compat-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-skill-delivery-probe.ts`
- `plugin/scripts/agy-compat-probe.ts`
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/probe-args-prelude.ts`
- `plugin/test/probe-args-prelude.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5.md`
