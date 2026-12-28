---
id: gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull
title: "semantic-dedup-scan: three byte-identical re-declarations of
  gate-script-base's exported readFileOrNull (same try/readFileSync/catch-null
  body) in three files that already import g"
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
three byte-identical re-declarations of gate-script-base's exported readFileOrNull (same try/readFileSync/catch-null body) in three files that already import gate-script-base

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798458080879` · ts `2026-12-28T11:41:20.879Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|readtext-three-copies-of-readfileornull`
- 观测符号：`readText`、`readFileOrNull`
- 涉及文件：
- `plugin/scripts/codebuddy-stage1-selfcheck.ts:161`
- `plugin/scripts/host-parity-check.ts:81`
- `plugin/scripts/host-doctor.ts:121`
- `plugin/scripts/gate-script-base.ts:529`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|readtext-three-copies-of-readfileornull` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T11:41:20.879Z

## 处置（Disposition，2026-12-28 由派发链执行）

**复核**：三处 `readText` 与共享家 `gate-script-base.ts:529 readFileOrNull` 逐字同体
（`try { return fs.readFileSync(p, 'utf8') } catch { return null }`，仅空白/引号/分号/参数名不同），
且三个文件**修复前就已** `import { … } from './gate-script-base.ts'` ⇒ 纯维护性重复，共享家已存在，
没有任何调用点需要新增依赖。

**硬规则 5b 同载体扫查**（同一结构谓词对 `plugin/scripts/**` + `packages/**` 干跑，非只修被报的那三个）：
找到**第四处**同体、不同名的副本 `shell-exec-bench.ts:343 readTextFile`（同样早已 import 该模块），
一并迁移 —— 让这一类闭合，而不是留一半给下一轮例程再抓一次。

**处置结论 = 修掉**（不走「已有机制在管」分支）：删除四处本地声明，调用点改指共享 reader。

**前后读数（同一结构谓词；develop 与 worktree 各读一次；标识符归一化后比对）**：

- before = **5** carriers：`codebuddy-stage1-selfcheck.ts:161 readText(p)` /
  `host-parity-check.ts:81 readText(p)` / `host-doctor.ts:121 readText(file)` /
  `shell-exec-bench.ts:343 readTextFile(p)` / `gate-script-base.ts:529 readFileOrNull(p)`（共享家本身）
- after = **1** carrier：`gate-script-base.ts:529 readFileOrNull(p)`（唯一允许的定义点）

**防复发（机制，不是提醒）**：新增棘轮
`plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs` ——
结构 + 名字无关谓词（function 声明与箭头 const 两种形态、标识符归一化），并在**真树**上做双向控制：
插入一份副本 ⇒ AC1 两条变红；移除 ⇒ 5 条全绿。

**提交**：`55dcecd19`（实现，4 文件）· `3046ee241`（棘轮，1 文件）。

## 证据（readings，2026-12-28 实跑）

- **scoped 门（与 driver fan-in 同一入口）**：`bash scripts/test.sh --for-task
  gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull --allow-thin`
  ⇒ `tests 233 / pass 233 / fail 0`，`EXIT=0`（merge develop 之后跑；worktree 内先预构建 dist）。
- 棘轮自体：`node --test plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs`
  ⇒ `tests 5 / pass 5 / fail 0`；真树注入副本 ⇒ AC1 两条红，移除 ⇒ 复绿（读数可假，非回声）。
- 同家族 parser 棘轮（未被本次改动破坏）：`plugin/test/gate-script-base-adoption.test.mjs` ⇒ `tests 30 / pass 30 / fail 0`。
- 行为不变（真跑，不是断言）：`host-parity-check.ts --root .` ⇒ `RESULT: COMPATIBLE (exit 0)`；
  `codebuddy-stage1-selfcheck.ts --no-live` ⇒ `NOT-EVALUATED (exit 3)`（离线预期，⛔ 不是 pass）；
  `shell-exec-bench.ts` 的 `hostReadings()` 直调返回真实读数（cpuinfo/meminfo/psi 三条 null-reader 路径）。
- `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ `PASS … none in dead set (after=15)`，`EXIT=0`。
- `anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK … 5 actual file(s), all within declared Touches`。
- ⚠️ 观察（**未在本任务修**，属另一类，非本 finding 的同体重复）：`host-resource-adapter.ts:291`
  另有自己的二参 `readFileOrNull(dir, file)`（`path.join` + `.trim()`）—— 名字撞车、契约不同，
  因此棘轮按**函数体**而非名字判定。

## ADR-007 依赖轴读数

- L_D 依赖边: added=0 removed=0（四个载体修复前均已 import gate-script-base，本次只删本地 helper、只加 import 说明符）
- 该轴仍暗,理由:纯文件内 helper 重复消除，模块依赖图未变（added=0/removed=0），L_G 未在本 worktree 取 archguard 读数

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `readtext-three-copies-of-readfileornull`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798458080879`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/shell-exec-bench.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.md`
