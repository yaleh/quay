---
id: gap-routine-semantic-dedup-scan-mcp-server-bootstrap
title: "semantic-dedup-scan: Per-provider entrypoints are the intended ABI shape
  but the registration/bootstrap scaffolding is copy-pasted and already drifted:
  native/github/core wire stdi"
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
Per-provider entrypoints are the intended ABI shape but the registration/bootstrap scaffolding is copy-pasted and already drifted: native/github/core wire stdin-close shutdown, backlog does not, and core additionally monkey-patches console.log onto stderr.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798112340226` · ts `2026-12-24T11:39:00.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|mcp-server-bootstrap`
- 观测符号：`startMcpServer`
- 涉及文件：
- `packages/quay-backlog/src/mcp-server.ts:16`
- `packages/quay-github/src/mcp-server.ts:18`
- `packages/quay-native/src/mcp-server.ts:88`
- `packages/quay/src/mcp-server.ts:351`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|mcp-server-bootstrap` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:39:00.226Z

## Disposition

**复核按臂做，不整段接受 rationale**：本条的 `rationale` 与上一轮 finding 逐字同源 ——
`.quay/routine-findings.jsonl` 里 runId `semantic-dedup-scan-1797348992009` 的 `start-mcp-server-bootstrap`
其 rationale 与本条前半段一字不差，本条只多了一个从句。探针的**实际信号**是
`symbols:["startMcpServer"]` + 四个文件 + `verdict: divergent-implementation`（四份入口体互不相同）；
那句转向过来的散文则**已经过期**。硬规则 5/2：逐臂复核，不让转抄的句子冒充现状。

1. **「native/github/core wire stdin-close shutdown, backlog does not」——STALE，树上已不成立**：
   四份 `mcp-server.ts` 现在都只经 `connectStdioServer()` 走共享 tail（代码位 `grep -c 'connectStdioServer('`
   = 1/1/1/1），且无一自建 `process.stdin.on("close")`（0/0/0/0）。backlog 的那次漏做由 33850b9a2
   （2026-12-15 23:54，上一轮同族任务的抽取提交）修好，并由
   `packages/quay/test/mcp-server-bootstrap.test.mjs` 的 CARRIER 用例钉住。⇒ **这半句已有机制在管**
   （共享 bootstrap + 载体测试），本轮无待修；它仍在 finding 里，是因为探针把上一轮的 rationale 一起
   带了过来（该文本在 33850b9a2 之后已过期约一天），不是树上现状。
2. **「registration/bootstrap scaffolding is copy-pasted」——属实，是本轮处置对象。** 以
   `source-text-lib.codeOnlyText`（注释不参与判定，硬规则 2）在 develop 1ba85519 上计数：
   `new McpServer({…})` 4 处 + `provider://manifest` 的 `JSON.stringify(readManifest())` 3 处 +
   `console.log =` 1 处 = **8 处手搓 head 脚手架，散在 4 个入口**。
3. **「core additionally monkey-patches console.log onto stderr」——属实，而且是结构性漂移**：
   那道把 stray `console.log` 挡在 JSON-RPC 通道外的 guard 只有 Core 有（1/0/0/0）。Provider 进程里出现
   一行 bare `console.log`，严格客户端会判定整条流损坏并丢掉整个 server（Core 注释里记的
   `server name quay failed to load` 事故）；今天三个 Provider 都不调 `console.log`，所以这条**此前只是
   潜伏**——但「同一职责四份拷贝、只有一份写了」正是本 finding 要消掉的东西。

**处置 = extract（requested action）**，提交 ff14804be（+ 两次 merge develop）：
- `packages/quay/src/mcp-server-bootstrap.ts` 新增 `createMcpServer({ name, version?, manifest? })`：
  **① 先 `installStdoutGuard()`** → ② `new McpServer({ name, version: version ?? "0.0.1" })` →
  ③ 传了 `manifest` reader 就注册 `provider://manifest`（三份拷贝合并为一处定义，描述串由 `name` 生成，
  与改前三份逐字一致）。该模块此前已是 connect/stdin-EOF tail 的唯一家（33850b9a2）——现在 head 与 tail 同家。
- 四个入口的首条可执行语句改为 `const server = createMcpServer({ name: "quay-…", manifest?: readManifest })`。
  Core 不传 `manifest`：它的 `provider://manifest` 是配置加载后对已启用 Provider 的 PROXY（每 Provider 一条
  真实 resource），与静态 self-declaration 不是一回事，行为未变。
- 计数（同一 `codeOnlyText` 口径，develop vs 本工作树）：head 脚手架 **before=8 / after=0**；其中
  `console.log =` 在 Core 1→0，三个 Provider 0→0（它们经工厂**继承** guard，而不是自己再写一份）。

**残余（写明，⛔ 不当已解决）**：四份 `startMcpServer` 的**函数体**仍互不相同 —— 它们注册的工具本来就不同，
per-provider 入口是 ABI 的有意形状。本刀消除的是它们之间**共享脚手架**的重复，不是入口本身；若
`semantic-dedup-scan` 的探测轴只是「同名符号出现在多文件且体不同」，它**仍可能再立案**。
`metric: concept_recurs_after_merge` 由例程下一轮自己测（本任务不代它断言，也不把「我修了」当成它的读数）。

**可核证据**
1. 头脚手架的 before/after 是真数出来的：`git show develop:<file>` vs 工作树，同一 `codeOnlyText` 判定，
   逐文件 2+2+2+2 → 0+0+0+0（合计 8→0）。
2. 行为面（协议级，不是「源码里有个调用」）：`packages/quay/test/mcp-server-bootstrap.test.mjs` 新增三例，用
   真实 `InMemoryTransport` 握手验证 —— 广告身份 `{name, version:"0.0.1"}`、`resources/list` **恰好一条**
   `provider://manifest` 且其内容等于传入 reader 的返回值、不传 reader 时 `resources` capability **缺席**、
   以及 guard：`createMcpServer` 连调两次后一行 `console.log("bare %s %d")` 只落 stderr 一次
   （`bare log 7` + 换行，不叠加）。7/7 绿。
3. 负控制（证明 CARRIER 半真能咬）：把 `packages/quay-backlog/src/mcp-server.ts` 临时改回
   `new McpServer({…})` ⇒ 只有 CARRIER 用例转红，并逐条点名
   `packages/quay-backlog/src/mcp-server.ts: never calls createMcpServer()` 与
   `… constructs its own McpServer instead of using the shared bootstrap`；还原后复绿。
4. 回归面（本工作树实跑）：`packages/quay/test/mcp-server.test.mjs`（QN-036 / DIR-007 全绿）、
   `packages/quay/test/mcp-stdout-purity.test.mjs`（**37 tool calls / 39 行 stdout 全为 JSON / 4 行进度被
   导向 stderr / 负控制抓到 1 行 junk**）、`packages/quay/test/mcp-handlers.test.mjs` 10/10、
   `packages/quay/test/mcp-server-deadlock-repro.test.mjs` 1/1、`packages/quay-github/test/mcp-server.test.mjs`
   1/1、`packages/quay-github/test/task-check-passthrough.test.mjs` 1/1、
   `packages/quay-backlog/test/mcp-server.test.mjs` 5/5。
5. 门与扫描（本工作树实跑）：`worker-driver --verify-run` ⇒ `classification:"green"`, exit 0, 54.1s；
   `--verify-rerun` ⇒ `nothing-to-rerun`；merge develop 后与最终 HEAD 各跑一次
   `bash scripts/test.sh --for-task … --allow-thin` ⇒ **两次 exit=0**；
   `registry-bare-filename-scan.ts --check` ⇒ PASS, exit 0；
   `worker-driver --write-scoped-gate-cache` 以 develop **32a009d05** 写入（= 该次 scoped 门实际受测的 merge 基点；
   其后 develop 又前进 333f9c64，delta 只有 `tasks/gap-driver-activation-…md` 一行状态 ⇒ 与测试面无关，
   故不让缓存标一个未受测的 sha）。
6. `node_modules/.bin/tsc --noEmit -p tsconfig.json` ⇒ exit 0。

## Dark axis (ADR-007)
- L_G mcp-server-bootstrap: head-copies-before=8, head-copies-after=0（`new McpServer({…})` 4 + `JSON.stringify(readManifest())` 3 + `console.log =` 1；`source-text-lib.codeOnlyText` 口径，`git show develop:<file>` 与工作树同口径计数）
- 该轴仍暗,理由:L_D（archguard package cycles）本轮未取读数——本刀只在既有 package 内新增一个导出并替换四处 import，不新增跨包依赖边

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `mcp-server-bootstrap`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798112340226`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay-backlog/src/mcp-server.ts`
- `packages/quay-github/src/mcp-server.ts`
- `packages/quay-native/src/mcp-server.ts`
- `packages/quay/src/mcp-server.ts`
- `packages/quay/src/mcp-server-bootstrap.ts`
- `packages/quay/test/mcp-server-bootstrap.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-mcp-server-bootstrap.md`
