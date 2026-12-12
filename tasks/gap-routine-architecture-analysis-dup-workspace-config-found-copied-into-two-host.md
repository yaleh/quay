---
id: gap-routine-architecture-analysis-dup-workspace-config-found-copied-into-two-host
title: "architecture-analysis: archguard detect_duplicates group
  75e83603dc376330 (79 tokens / 9 statements / 9 savable lines): the 9-line
  .quay/config.yml ancestor walk that both files la"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
archguard detect_duplicates group 75e83603dc376330 (79 tokens / 9 statements / 9 savable lines): the 9-line .quay/config.yml ancestor walk that both files label 'the Quay server's workspace rule' is copied verbatim into the agy and codebuddy MCP path probes, so a change to the server's workspace rule leaves both probes silently measuring the old rule.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-workspace-config-found-copied-into-two-host-probes`
- 观测符号：`workspaceConfigFound`
- 涉及文件：
- `plugin/scripts/agy-mcp-path-probe.ts:284`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:414`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Move workspaceConfigFound into the shared probe primitives module and import it from both probes; pin it with a fixture test covering the root-termination and nested-workspace branches.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-workspace-config-found-copied-into-two-host-probes` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-workspace-config-found-copied-into-two-host-probes`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence（2026-12-12）

**处置结论：修掉**（real-duplication，⛔ 不是「已有机制在管」）。archguard detect_duplicates 组
`75e83603dc376330` 的两份 9 行 workspace 规则已收敛为一处实现，并留下可复核的读数与 fixture。

- 复核：finding 在载体中逐字存在（`.quay/routine-findings.jsonl:4568`，runId
  `architecture-analysis-1797055551496`，files 恰为 `agy-mcp-path-probe.ts:284` /
  `codebuddy-mcp-path-probe.ts:414`，verdict `real-duplication`）。
- 修复：新增 `plugin/scripts/probe-primitives.ts`，导出唯一的 `workspaceConfigFound`（逐字保持原语义：
  `path.resolve` 起点 → 逐级 `dirname` 找 `.quay/config.yml` → `parent === cur` 时终止返回 false）；
  `agy-mcp-path-probe.ts` 与 `codebuddy-mcp-path-probe.ts` 的本地副本**删除**（不是保留别名），两处均改为
  `import { workspaceConfigFound } from './probe-primitives.ts'`。
- 可核读数（2026-12-12 实跑）：
  - `grep -rn "function workspaceConfigFound" plugin/scripts --include=*.ts` → 1 行，且只在 `probe-primitives.ts`
  - 两个 probe 各 1 条 import → 本地实现副本 0
- 测试：`plugin/test/probe-primitives.test.mjs`（`node:test`，`@test-group engine`）覆盖 finding 点名的两支：
  **nested-workspace**（祖先携带 `.quay/config.yml`，深层 cwd 命中；near-miss 的 `config.yaml`/文件形 `.quay` 不命中）
  与 **root-termination**（无 config 的链走到 `/` 返回 false）。递归地板坏掉时该调用会挂住，故该 arm 带 10s
  timeout；若本机祖先链本身带 config.yml，则该 arm **skip 并点名那个祖先**，⛔ 不伪装成已验证。
  实跑：`node --experimental-strip-types --test plugin/test/probe-primitives.test.mjs` → tests=4 pass=4 fail=0 skipped=0。
- 声明：新库已进 `plugin/scripts/capability-catalog-declarations.json`
  （QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER）；`capability-catalog --summary`
  → `454 scripts | 454 declared | 0 unclassified`。
- 载体：实现提交 `c69a538d7`（task 分支），5 files changed。
- L_D workspaceConfigFound: declarations=1 importers=2 local_copies=0

## Touches
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `plugin/scripts/probe-primitives.ts`
- `plugin/test/probe-primitives.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-dup-workspace-config-found-copied-into-two-host.md`
