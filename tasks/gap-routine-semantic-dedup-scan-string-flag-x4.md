---
id: gap-routine-semantic-dedup-scan-string-flag-x4
title: "semantic-dedup-scan: Four byte-identical three-line flag narrowers over
  the same baseParseArgs output, and all four files already import that parser."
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
Four byte-identical three-line flag narrowers over the same baseParseArgs output, and all four files already import that parser.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|string-flag-x4`
- 观测符号：`stringFlag`
- 涉及文件：
- `plugin/scripts/agy-compat-probe.ts:181`
- `plugin/scripts/agy-mcp-path-probe.ts:161`
- `plugin/scripts/codebuddy-compat-probe.ts:216`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:215`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
Export stringFlag(flags, name) from gate-script-base.ts next to flagValue and call it from all four probes.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|string-flag-x4` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## Disposition

**修掉（fixed）**。载体记录已复核为真：`.quay/routine-findings.jsonl` 存在 `findingId:"string-flag-x4"` /
`kind:"byte-identical-body"` / `verdict:"real-duplication"` 的记录（runId `semantic-dedup-scan-1797055050918`），
四个文件各自声明同一 arity-1 闭包：

```
const stringFlag = (name: string): string | undefined => {
  const value = parsed.flags[name];
  return typeof value === 'string' ? value : undefined;
};
```

处置 = 抽取到 `plugin/scripts/gate-script-base.ts` 的 `stringFlag(flags, name)`（紧邻 `flagValue`），
四个探针改为 `stringFlag(parsed.flags, '<name>')`。抽取把 `flags` 放在**第一个参数**（而非闭包捕获），
让取值来源在调用点仍然可见 —— 沿用 `flagValue` 自己的契约（它读原始 argv，`stringFlag` 读 `parseArgs()` 的
typed 结果，是同一问题在两个阶段的半边）。四个文件本来就已 import 该模块，所以共享家早已存在，私有副本
纯属维护债 —— 与 `flagValue` / `resolveRoot` / `parseJsonArg` 的处置同形。

实跑读数（worktree `task/gap-routine-semantic-dedup-scan-string-flag-x4` 内）：

- `grep -c "const stringFlag"` 四个探针 = `0 0 0 0`（私有副本已无）
- `grep "stringFlag" ... | grep import` = 四行，四个探针全部 import 自 `./gate-script-base.ts`
- `grep -c "stringFlag(parsed.flags"` = `3 / 5 / 2 / 5`，合计 15 个调用点（= 抽取前 15 个调用点，一个没漏）
- `grep -n "^export function stringFlag"` = `plugin/scripts/gate-script-base.ts:341`（单一正本）
- `node --test plugin/test/gate-script-base.test.mjs` = 103/103 pass，含五条 stringFlag 判据
  （谓词空转守卫 / 行为与 3b 差量 / plugin/scripts 内唯一定义 / 四载体 import / 删导出则 consumer 链接失败）
- `node --test plugin/test/agy-stage1-adapter.test.mjs` = 46/46 pass；
  `plugin/test/codebuddy-stage1-adapter.test.mjs` = 28 pass / 1 skip（两者真跑这四个探针）
- `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-string-flag-x4 --allow-thin` = 182/182 pass, exit 0

硬规则 5b 清扫（`plugin/scripts/*.ts`，code-only 位置判定）：精确 body 谓词命中 = **1**（本文件），四个载体归零；
`parsed.flags[...]` 的其它 narrower = `shell-exec-bench.ts:1129` 的 `str`，其契约为
`typeof v === "string" && v.length > 0 ? v : undefined`（**空串 ⇒ 视为未给**，以便后续 guard 报 usage error），
与 `stringFlag` 在 `--root ""` 上**故意不一致**，合并会静默让那个 guard 失效 ⇒ 记录、**不折**，
并在测试里钉一条差量防未来误合。另 `packages/quay/src/cli/task-log.ts:505` 的
`stringFlag(v: unknown): string | null` 是 arity-1、取值非 flags 记录、在 package 边界另一侧（Core 不得 import plugin/scripts）⇒ 同样不折。

## ADR-007 暗轴记录
- L_D：该轴仍暗,理由:本任务未跑 archguard 读数（L_D/L_G 无本轮实测）；该变更只是 plugin/scripts 内部去重，四个载体**抽取前就已 import** `gate-script-base.ts`，不新增任何模块边，故依赖结构/环结构不可能因此变化。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `string-flag-x4`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/agy-compat-probe.ts`
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-compat-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-string-flag-x4.md`

## Blocker

**2026-12-12T06:41:23.220Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:485916) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
