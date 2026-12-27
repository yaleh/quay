---
id: gap-routine-semantic-dedup-scan-tail-truncation-pair
title: "semantic-dedup-scan: Byte-identical seven-line tail-truncation
  recorders, one exported and one private, with no format or stream helper
  module anywhere in either surface."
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
Byte-identical seven-line tail-truncation recorders, one exported and one private, with no format or stream helper module anywhere in either surface.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|tail-truncation-pair`
- 观测符号：`boundedTail`、`tail`
- 涉及文件：
- `plugin/scripts/open-semantic-discovery-routine.ts:1039`
- `plugin/scripts/report-model-host.ts:454`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|tail-truncation-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## Disposition

**已修掉**（finding 的 requested action = `extract`）。⛔ 不是「已有机制在管」，也不是「已注意到」。

抽取落点：新叶子模块 `plugin/scripts/stream-text-lib.ts`，承载 `boundedTail` / `boundedHead`。

- `plugin/scripts/open-semantic-discovery-routine.ts`：删掉导出的 `boundedTail` / `boundedHead` 两处定义，
  改为 import 后**原样 re-export**。导出面不动是硬要求 —— `plugin/scripts/cross-project-dogfood-routine.ts`
  与该例程自己的测试都从这里 import 这对记录器，抽取不搬它们的 import 路径。
- `plugin/scripts/report-model-host.ts`：删掉私有 `tail`（finding 点名的第二份），调用点改
  `boundedTail(r.stderr, 4_000)`。

**为什么是新模块、而不是塞进最近的共享文件**（硬规则 5b 的反向半边：「复用」不等于「放进最近的那个文件」）：
`source-text-lib.ts` 问的是「扫描源码文本时的注释 / 位置 / 实参区间语义」，`gate-script-base.ts` 是 gate
脚本的 CLI 前导 —— 两者都不是「一次子进程调用的有界流记录器」。契约不同（`truncated` + `chars` 与读数一起
返回、缺流 / 非字符串读作空串），归入任一都会让那两者的声明问题变得不诚实。

**刻意不折叠的近邻**（不同类，不是漏掉的第三份副本）：`quality-gate-driver.ts` 与
`codebuddy-probe-lib.ts` 返回的是**字符串**（把省略号 / 字节数拼进文本，不携带 `truncated`/`chars` 读数）；
`packages/quay/src/core/acceptance-runner.ts` 保留两端并插 `…` 标记，且 Core 不得 import `plugin/**`
（`import-graph-check.ts` 的 reverseEdges=0 守着这一条）。合并会改变它们的调用方收到的东西。

## Evidence

**判据（一条命令，实跑）**：`node --test plugin/test/gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs`
→ `tests 8 | pass 8 | fail 0`。

**before / after 读数**（`git grep -c "truncated: true, chars:" <ref> -- plugin/scripts`）：
- before（`develop`）：`open-semantic-discovery-routine.ts:2` + `report-model-host.ts:1` —— **2 个载体**
- after：`stream-text-lib.ts:2` —— **1 个载体**（tail + head 两半 = 整对记录器已归位）

守这一条的谓词是**结构性且名字无关**的（`length<=` → `truncated: false` → `slice(` → `truncated: true`
+ `chars:`），并按位置判定（注释掩码，硬规则 2）：逐字退役体、改名 local、换外层名都仍判为副本；三个返回
字符串的近邻 + 一个「没有 truncated 位」的记录都不判。两个方向都在该测试里（硬规则 3b：只朝一个方向绿的
谓词是回声）。

**新 `.ts` 进 `plugin/scripts` 必须同步的注册面**（逐条实跑）：
- `bash plugin/scripts/capability-catalog.sh --summary` → `504 scripts | 504 declared | 0 unclassified`，exit 0
- `node …/select-tests-for-touches.ts --scan-scope-audit` → `unclassified: 0`、`OK: every scan-type test is declared or exempt`（本任务的测试自己 `readdirSync(plugin/scripts)`，属 directory-scan ratchet，已登记进 `plugin/scripts/scan-scope-declarations.json`）
- scoped gate `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-tail-truncation-pair --allow-thin` → `tests 442 | pass 442 | fail 0`，exit 0
- `fan-in-ts-typecheck-gate.ts` → `typecheck GREEN — ADMITTED`，exit 0
- `anti-drift-touches-check.ts --task … --worktree … --merge-target develop` → `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`

## ADR-007 dark axis

- L_D import-graph-check: files=809 edges=2647 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（worktree 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G 该轴仍暗,理由:本次 diff 只在 plugin/scripts 内新增一个叶子模块并改两处 import / 调用点（无跨包依赖边、无模块环、无并发或资源行为变化），archguard 的 L_G 仪器本轮未跑；L_D 读数见上一行。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `tail-truncation-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/report-model-host.ts`
- `plugin/scripts/stream-text-lib.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-tail-truncation-pair.md`

## Blocker

**2026-12-27T17:42:16.291Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：95f6571a-a48c-4ca4-a082-12d191217924
