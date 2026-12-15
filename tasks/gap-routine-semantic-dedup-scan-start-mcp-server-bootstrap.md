---
id: gap-routine-semantic-dedup-scan-start-mcp-server-bootstrap
title: "semantic-dedup-scan: Per-provider entries are the intended ABI shape,
  but the bootstrap scaffolding is copy-paste and already drifted:
  native/github/core install the stdin-close sh"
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
Per-provider entries are the intended ABI shape, but the bootstrap scaffolding is copy-paste and already drifted: native/github/core install the stdin-close shutdown, backlog does not.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797348992009` · ts `2026-12-15T15:36:32.009Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|start-mcp-server-bootstrap`
- 观测符号：`startMcpServer`
- 涉及文件：
- `packages/quay/src/mcp-server.ts:351`
- `packages/quay-backlog/src/mcp-server.ts:16`
- `packages/quay-native/src/mcp-server.ts:85`
- `packages/quay-github/src/mcp-server.ts:18`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|start-mcp-server-bootstrap` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:36:32.009Z

## Disposition

**复核（finding 属实，且是漏做而非有意）**：`git log -S'process.stdin.on("close"'` 指向唯一的引入提交
39cca37ec（gap-suite-speedup，2026-08-02），其提交信息自己写的是「src fix, **all 3 packages**」——
当时四份 mcp-server.ts 里只改了三份，`packages/quay-backlog/src/mcp-server.ts` 自 2026-07-23 起再未
被触碰，因此它是四份拷贝里唯一没有 stdin-EOF shutdown 的一份。这正是「复制粘贴的 bootstrap 会漂移」的
实例，不是设计选择。

**处置 = 抽成一处（requested action: extract）**：新增 `packages/quay/src/mcp-server-bootstrap.ts`
的 `connectStdioServer(server, { closeResources?, handleSignals? })`，把「connect → 资源清理挂在
transport.onclose → stdin EOF 关闭 transport → 可选 SIGTERM/SIGINT 清理后 exit」整段收进唯一实现；
四份 `mcp-server.ts` 全部改为走它，且不再自建 transport、不再自带 EOF handler。Core 行为逐字保留
（并行 `closeAllProviders` + 信号退出 0），三个 Provider 不传清理、不装信号 handler（与改前一致）。

**⛔ 不夸大：这条 drift 是「已发生但当下潜伏」**。实测（Node v24.21.0，本机，2026-12-15）
`StdioClientTransport.close()` 耗时：quay-backlog 改前 **9ms**，装了该 handler 的 quay-github **9ms** /
quay-native **12ms**，子进程均正常退出——单进程、无存活句柄的 Provider 在当前 Node 上 EOF 后本来就能退。
该 handler 真正承重是在**进程跨断连持有句柄**时（Core 的 provider 子进程：39cca37ec 实测 2028ms→65ms；
或 Provider 自己 mid-call 起的 `gh` 子进程）。所以本次处置的价值是**消除漂移的成因**（一处实现，新
Provider 不可能漏写），而不是「修好了一个可观测的退化」——两者不混为一谈。

## 处置证据（可核）

1. 共享实现唯一：`packages/quay/src/mcp-server-bootstrap.ts`（本刀新增）。
2. 四个生产载体全部改走它，且无一手工 tail（代码位判定，注释不算）：
   `grep -n "connectStdioServer" packages/*/src/mcp-server.ts` ⇒ 4 个调用点 + 3 个 import + Core 自身
   import；`grep -n "new StdioServerTransport()\|process.stdin.on("close")" packages/*/src/mcp-server.ts`
   ⇒ 0 命中（改前 4 / 3 命中）。
3. 回归测试 `packages/quay/test/mcp-server-bootstrap.test.mjs`（`// @test-group product`）3/3 绿：
   - BEHAVIOR：stdin EOF 确实关闭 transport 并跑到调用方的 `closeResources`（不是「源码里有个调用」）；
   - 默认臂：不传 `handleSignals` 时不装进程级信号 handler；
   - CARRIER：四个 `mcp-server.ts` 都走共享 bootstrap、且不自建 transport / 自带 EOF handler
     （用 `source-text-lib.codeOnlyText` 只看代码位，注释里的说明既不能满足也不能触发判定）。
4. **负控制（证明第 3 条的 CARRIER 半真在测）**：把 `git show HEAD:packages/quay-backlog/src/mcp-server.ts`
   写回（即改前的漂移状态）重跑 ⇒ 只有 CARRIER 测试转红，且逐条点名
   `packages/quay-backlog/src/mcp-server.ts: never calls connectStdioServer()` 与
   `…: constructs its own StdioServerTransport …`；还原后 3/3 复绿。
5. 回归面：`packages/quay/test/mcp-server.test.mjs`、`packages/quay-github/test/mcp-server.test.mjs`、
   `packages/quay-backlog/test/mcp-server.test.mjs`、`packages/quay/test/mcp-stdout-purity.test.mjs`
   8/8 绿；`packages/quay/test/mcp-server-deadlock-repro.test.mjs`（Core 关停/孤儿冲突面）1/1 绿；
   四包 `tsc --noEmit -p packages/<pkg>` 均 exit 0。

## Dark axis (ADR-007)
- L_D archguard: packageCycles=0 maxScc=1（`archguard_detect_cycles(outputScope=package)`，主检出快照
  scope b4f87b21；该快照 `generatedAt 2026-12-15T12:31:02Z` 早于当轮 HEAD 79a20f6e ⇒ **stale**，如实标注。
  本刀在 package 层不新增边：provider→`packages/quay/src` 的边早已存在（quay-native/github/backlog 三份
  src 都在 edgeDeletions 里），Core 不 import 任何 provider）
- L_G hand-rolled-stdio-transports: before=4 after=1（同一 grep：`new StdioServerTransport()` 在
  `packages/*/src/mcp-server.ts` 的**代码行**计数；改前 4 份各自构造，改后只剩共享模块自身 1 处。
  这是本条 finding 所测的重复轴本身的读数）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `start-mcp-server-bootstrap`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797348992009`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/mcp-server.ts`
- `packages/quay/src/mcp-server-bootstrap.ts`
- `packages/quay-backlog/src/mcp-server.ts`
- `packages/quay-native/src/mcp-server.ts`
- `packages/quay-github/src/mcp-server.ts`
- `packages/quay/test/mcp-server-bootstrap.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-start-mcp-server-bootstrap.md`