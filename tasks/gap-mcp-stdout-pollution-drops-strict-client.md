---
id: gap-mcp-stdout-pollution-drops-strict-client
title: MCP stdout 污染（init/lifecycle/action 的 console.log）会让严格客户端丢弃整个
  server；probe 与回归测试必须能抓到
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`init` 与 5 个 lifecycle 动词把人类可读的进度行用裸 `console.log` 写到 MCP 的 JSON-RPC 通道（`stdout`）。agy 的 Go 客户端（`mcp_manager.go:2233`）遇到第一个非 JSON 字节即判定协议违规并**丢弃整个 server**，此后该会话所有 quay 工具调用失败（`server name quay failed to load`）。实测于 agy 会话 `8ecd061d-196b-4f50-a6f7-7c1ee22c424e`（2026-12-10，agy 1.5.27 / `gpt-6.1-sol` / workspace `meta-cc`）。

**P0-1 已在本任务分支落地**：`packages/quay/src/mcp-server.ts:304` 的 `runInit({...})` 已补 `log: (line) => process.stderr.write(line + "\n")`，提交于 branch `task/gap-mcp-stdout-pollution-drops-strict-client`（commit `3a3abac1b`，+18/−1）。raw-stdio 探针读数：`init` 的 4 条进度行全部转到 stderr，`stdout` 非 JSON-RPC 行数 = 0。

**为什么这组 A/B 是决定性的**（同一台机器、同一个 `init`、同一个 agy 二进制，只换注册的 dist）：

| run | 注册的 dist | agy 报告的结果 |
|---|---|---|
| CONTROL（未修，`~/.local/share/quay/quay.js` 0.34.0） | `node /home/yale/.local/share/quay/quay.js mcp` | `init` → `invalid character 'u' looking for beginning of value`；`task_list` 同样失败 |
| TREATMENT（本分支 dist） | `node <worktree>/packages/quay/dist/quay.js mcp` | `task_list succeeded: yes`；无错误文本 |

掉线日志按 run 一一对应：CONTROL 落在 `~/.gemini/antigravity-cli/log/cli-20261210_110910.log:112`（`W1210 11:09:20.505835 1199 mcp_manager.go:2233] MCP server connection closed unexpectedly for quay: invalid character 'u' ...`）；TREATMENT 时间窗（≥11:10）内**0 条**新记录。

**本任务剩下的工作**：`gate/lifecycle.ts` 的 13 处与 `action.ts` 的 2 处裸 `console.log` **没有任何 `log` 通道可传**（`LifecycleArgs` 无 `log` 字段、`deliverTrigger` 无 `log` 参数）；host probe 用 `catch { continue }` 静默吞掉污染行；probe 从不发 `tools/call`。这三处让「绿」失去意义——这是本任务真正的长期价值。

**为什么本仓测试一直全绿**（三处盲区，逐条实测）：① 官方 SDK client 对不可解析行触发 `onerror` 后**继续**（同一台机器、同一个 `init`：SDK 报错 4 次却 A/B/C 全绿）；② `plugin/scripts/agy-mcp-path-probe.ts:316-320` 是 `try { JSON.parse } catch { continue; }`；③ 该文件 `grep -c "tools/call"` = **0**，`agy-stage1-selfcheck.sh` 的 Stage-4 证据是 `tools/list` 产物（29 个 tool 文件 = 29 次 list、0 次 call）。

**污染面实测**（raw stdio，两个 dist 都复现，不是 stale dist）：`init` 4 行、`action_run` 3 行、`lifecycle_adjudicate`/`_promote`/`_retreat`/`_complete` 各 1 行、`task_write`+`completeReason` 1 行；`task_list`/`task_get`/`task_check`/`goal_list`/`goal_gate`/`gate_list`/`gate_run`/`meta_list`/`adr_list` 干净。**顺序实测**：污染行到达索引 1、`tools/call` 响应到达索引 2——严格客户端在读到结果之前就已死亡，于是出现「写入落地、调用方永远不知道」的静默分叉（硬规则 3b 禁止的形态）。

**诚实的边界**：`tasks/gap-agy-cli-quay-mcp-stage1.md`（status `done`）的 `verdict: compatible` 对它度量的东西（spawn/cwd/handshake/packaging）**是事实**，不追溯修改、不改它的结论；缺口作为本新任务登记。

**去重**：`tasks/` 中无任何任务覆盖「MCP stdout 纯净性 / `tools/call` 污染」（同类 grep 只命中不相关的 `gap-scoped-gate-reason-stderr-drops-stdout`、`gap-step-trace-reason-captures-gate-stdout` 等）；`task-granularity-advice.ts` 对本任务 Touches 返回 `peers: []`、`mentions: []`。

## AC

- [x] 本任务立案前已完成的最小切片被应用到本任务分支（fork point 为 develop HEAD，因此**不自动携带**）：把 `fix(mcp): pass a stderr log sink to runInit ...`（`3a3abac1b`，branch `handoff/gap-mcp-stdout-pollution-p0-1-init-log`，+18/−1）`git cherry-pick 3a3abac1b` 进 `task/gap-mcp-stdout-pollution-drops-strict-client`，并保留其注释（引用 agy 会话 `8ecd061d` 与 `mcp_manager.go:2233`）；Evidence 贴 cherry-pick 后的 `git log --oneline -1`。
- [x] 新增 `packages/quay/test/mcp-stdout-purity.test.mjs`，用 **raw stdio**（⛔ 不用 SDK `Client`——它会把污染吞掉）起 `node <dist>/quay.js mcp`，对**每个**已注册工具发一次 `tools/call`，断言 `stdout` 的**每一行**都能 `JSON.parse`；在未修的 dist 上该测试必须为红（当前 15 处污染站点）。
- [x] `gate/lifecycle.ts` 的 13 处 `console.log`（280/318/334/345/379/400/419/472/498/528/551/562/683）改为经 `LifecycleArgs.log` 的 sink；`mcp-handlers.ts` 的 5 个 lifecycle 调用点（331/692/725/759/796）传 stderr sink。
- [x] `action.ts:124-125` 的 2 处裸 `console.log` 经 `deliverTrigger` 新增的 `log` 参数；`mcp-handlers.ts:1193` 传 stderr sink。
- [x] `plugin/scripts/agy-mcp-path-probe.ts:316-320` **不再** `catch { continue }`：不可解析行计入 `unparseableLines` 并使 `verdict` 非 `compatible`。
- [x] 该 probe **至少发一次真实 `tools/call`**（无副作用的一次，如 `init --dry-run`），`grep -c "tools/call"` 从 0 变为 > 0。
- [x] `agy-stage1-selfcheck.sh` 的 Stage-4 证据要求「≥1 次成功 `tools/call`」；只有 `tools/list` 产物时判 `not-evaluated`（三值，不是 `compatible`）。
- [x] `startMcpServer()` 在 `connect(transport)`（`mcp-server.ts:575`）之前把 `console.log` 重定向到 stderr——进程级护栏，让未来任何裸 `console.log` 都不再污染通道（同时该行仍在 stderr 可见，不丢信息）。
- [ ] 一次真 agy 会话连调 `init` 与第二个工具，`~/.gemini/antigravity-cli/log/cli-*.log` 中**无**新增 `mcp_manager.go:2233` 掉线记录。本轮取不到这一读数：agy 2026-12-10 返回 `RESOURCE_EXHAUSTED (code 429): Individual quota reached`（91h52m16s 后重置），会话无法发起；恢复后取证命令：`agy mcp add quay node <worktree>/packages/quay/dist/quay.js mcp`，`agy --output-format json --print-timeout 200s -p='<先 init 再 task_list>'`，再 `grep -c 'mcp_manager.go:2233' ~/.gemini/antigravity-cli/log/cli-*.log`，用后 `agy mcp remove quay && agy mcp add quay node ~/.local/share/quay/quay.js mcp` 复原（待外部）。

## DoD

真实落地（不是「文件存在」）：在**一个真实 agy 会话**里先调 `init`、再调一个非 `init` 工具（如 `task_list`），两次都返回正常结果，且该会话时间窗内 `~/.gemini/antigravity-cli/log/cli-*.log` 没有新的 `mcp_manager.go:2233` 掉线记录；raw-stdio 纯净性测试对全部已注册工具为绿；probe 在一条被人为污染的输入上判 `not-compatible` 而不是 `compatible`。

本轮状态：后两条已在真实载体上取到读数（见 Evidence 的 before/after 与真实污染 probe 读数）；前一条（真 agy 会话）因 agy 配额 429 无法取证，与 AC8 同一外部阻塞，标（待外部）。

证据留档：A/B 两次 agy 调用的原文结果 + 掉线日志行号 + 探针 exit code + 纯净性测试的 before/after 计数，贴进本任务 Evidence 段。

## Evidence

**E1 — 最小切片 cherry-pick（AC1）**

```
44d87d786 test(mcp-purity): use node:test, and keep the call-status judgement in the probe
f2fc03f52 fix(mcp): route every human-facing progress line off the JSON-RPC stdout
d9414b598 fix(mcp): pass a stderr log sink to runInit so init progress lines leave the JSON-RPC stdout
```

`d9414b598` 即 `3a3abac1b` 的 cherry-pick（分支 fork point = develop `8aade0e91`，因此不自动携带）。原注释保留：`grep -c "mcp_manager.go" packages/quay/src/mcp-server.ts` = 1，且引用会话 `8ecd061d`。

**E2 — 纯净性测试 before/after（AC2；同一文件、同一断言、只换被判断的 dist）**

ARM A（本分支 dist，修后；测试体为 `node:test`，raw-stdio client 是被测的 harness 而非 runner）：
```
PASS: 29 tool calls, 31 stdout line(s) all parsed as JSON, 4 progress line(s) redirected to stderr, and the negative control caught 1 junk line
✔ mcp stdout purity: every registered tool call leaves an all-JSON stdout
```
ARM B（`QUAY_MCP_PURITY_CLI=~/.local/share/quay/quay.js`，修前安装版 0.34.0）：
```
AssertionError: 7 non-JSON line(s) reached stdout — a STRICT client (agy mcp_manager.go:2233) drops the whole server on the first one. First three:
  'out-of-band completion refused: reason must carry ≥8 non-whitespace chars (got 3) — ...'
  'FAIL — missing artifacts: ac, dod'
  'illegal transition: todo cannot complete (must be ready)'
  'AUDIT fail — missing artifacts: ac, dod'
  '[quay action run] manda not available — degraded delivery.'
  'Run this to drive the task:'
  "  Drive task MCP-PURITY-1 forward one status transition using its current status's Skill (see status_skill_map)."
```
7 行覆盖 lifecycle 的 4 条路径 + action 的 2 处 `console.log`（其中一条自身含换行 ⇒ 2 行）。测试红在**污染**上，不是红在工具缺失上。站点数（15）与场景行数（7）不同，是因为场景只走 7 条可达路径；AC 要求的是「未修的 dist 上为红」，已满足。ARM B 用的是机器上现存的 pre-fix 构建（0.34.0），不是本分支代码的回退构建——版本差异已写明。

**E3 — probe 在真实污染输入上的读数（AC5 主读数；AC4 的 verdict 侧）**

对**真实**（非 fixture）安装版 server `~/.gemini/config/mcp_config.json` 的 `quay` 条目，`--no-live --json`：
```
verdict: incompatible
tools: 29 | call: {"name":"init","ok":true,"error":null}
unparseableLines.count: 4
sample: ["detected test command: bash scripts/test.sh ...", "detected tmux session: quay-1 ...",
         "worktree root: /home/yale/work/quay-worktrees ...", "would-retire: .quay/plugin -> ../plugin ..."]
exit: 1
```
四条正是 `init` 的进度行：**call 成功、通道已脏**——严格客户端读不到这条成功响应（硬规则 3b 形态）。同一 probe 换成本分支 dist（临时 `agy mcp add quay .../worktree/.../dist/quay.js mcp`）：
```
verdict: not-evaluated   (--no-live ⇒ 未测 spawn cwd，三值诚实)
tools: 29 | call: {"name":"init","ok":true,"error":null}
unparseableLines.count: 0
```
`grep -c "tools/call"` 从 **0 → 8**（真实请求在 `request(4, 'tools/call', …)`，不只是注释）。probe 的 `init` 调用**必须**带 `root`（schema 必填）：早一版只发 `{dryRun:true}` 时 handler 在 schema 边界就拒绝，根本到不了 `runInit`，读数因此曾假绿为 0 条污染——本任务已修。

**E4 — selfcheck 三值（AC6）**

`node --test plugin/test/agy-stage1-adapter.test.mjs` ⇒ 37/37 pass，其中：
- `E7`（完整安装 ⇒ PASS，且断言 stdout 含 `real tools/call`）——fixture 现在**真的**提供一个应答 `tools/call` 的 server，不再用 `tools/list` 产物冒充 call 证据；
- `E15`（**只有 `tools/list` 产物、无可握手 server**）⇒ exit 3 + `no real tools/call was made` + `RESULT: NOT-EVALUATED`。

**E5 — Dark axis 实施轮复取（本任务分支 f2fc03f52 之后的树）**

- L_D plugin/scripts import graph（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok（files=663, edges=1940）
- L_G archguard package scope（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`）: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 evaluated=true 并 PASS

与立案基线（`c52ef8181`：0/0）一致：本轮只给既有函数加参数、把 `console.log` 换成注入 sink，未新增 `packages/**` 模块依赖边、未新增 package 边界。

**E6 — 真 agy 会话（AC8 / DoD 前半）：外部阻塞**

```
agy --output-format json --print-timeout 200s -p='...'
error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 91h52m16s.
AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429) ...","retryable":true,...}
```
会话在 1 turn / 0 token 处终止，未产生 `mcp_manager.go:2233` 记录也无法证明「无记录」——缺的是**读数**，不是能力。探针用的临时注册已复原：`agy mcp list` 现为 `node /home/yale/.local/share/quay/quay.js mcp`（与改动前一致）。

**E7 — 首次 scoped gate 的两条静态层红，都从源头修（未放宽任何棘轮）**

- `test-framework-policy-check`：新测试被拒（文件自带的 PASS/FAIL runner）。改为 `node:test`；raw-stdio client 保留为被测 harness。现 `PASS: every test file uses node:test or is a listed legacy exemption`。
- `sh-census-check`：selfcheck 一 invoke TS probe（`node … .ts`）就整个文件变成 embedded-interpreter .sh。第一版用 `node -e` 解析 probe 的 JSON，测得被收 **302 行**且多一个内嵌程序 ⇒ 改成 probe 的 `--call-status` 模式输出一个 token（判断留在 TS，硬规则 5b）。**最终形态**的读数是该文件 290 code lines、全仓 6870。轴位移按机制记进 `plugin/sh-census-baseline.json` 的 `_reanchorLog`（UPWARD +290，attribution = 该文件全部 code lines 从「不计」变为计入，residual 0），并提交（未提交的 bump 会被 shrink-guard 判红）。**注**：该条目最初按中间形态写成 +302/6882；`b0138e83e` 把解析器移进 probe 后，AC6 的「committed baseline == live reading」等式要求记录最终读数，故在**同一条目内**更正为 +290/6870（一次动作一条记录，不新增条目）。

**E8 — 落地方向的 suite 红归因（本轮，共 3 条）**

上一轮 fan-in 的 suite 有 3 个红，本轮逐条归因：

1. `plugin/test/sh-census-check.test.mjs` AC6（**本任务自己的**）：committed baseline 6882 vs live reading 6870 —— E7 的 `--call-status` 重构让 selfcheck 少了 12 code lines，而 baseline 仍停在中间形态。已在同条目内更正并提交 `ea5abe1f0`；该 test 现 23/23 绿（本轮在本 worktree 实跑）。
2. `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 的 2 条（**develop 侧既存红，不是本任务**）：`goals/AC-954-codebuddy-phase-0-的兼容与-mcp-路径测量可重复执行并保留真实读数.md` 的 `criterion` 要求 `plugin/scripts/codebuddy-compat-probe.ts` 与 `plugin/scripts/codebuddy-mcp-path-probe.ts` 存在，而这两个文件在 develop 上**不存在**（`git cat-file -e develop:<path>` 失败；该 goal 于 2026-12-10T03:44:56Z 由 `cli:4051061` 创建并激活，探针文件尚未由任何任务创建）。本任务 Touches 不含该 goal，`git diff --name-status develop...HEAD` 也未触碰任何 codebuddy 路径；该 test 在 develop 基线上逐字同红 ⇒ fan-in 的 baseline A/B 应判 exempt。**留给 develop 侧的任务/owner 处理，不在本任务分支改 goal。**

`git diff --name-status develop...HEAD -- '*.sh'` 仍只有 `M plugin/scripts/agy-stage1-selfcheck.sh`，census residual 0 不变。

**E9 — 续做轮：全树红已由 owner 任务落地清除，scoped 门复取绿（并更正 E8 的 A/B 预期）**

- 起始态：本 worktree 合并 develop 后，`packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 在本树红，签名与上一轮逐字相同（`goals/AC-954-…md → plugin/scripts/codebuddy-{compat,mcp-path}-probe.ts` 不存在）。
- 解药落地（**不是**本任务改 goal）：`gap-codebuddy-mcp-phase0-probe` 落地后 develop 携带三个探针（`git cat-file -e develop:plugin/scripts/codebuddy-compat-probe.ts` 成功）；本 worktree `git merge develop`（`4ff5b698e`）后同一测试 **25 tests / 25 pass / 0 fail**，红消失。
- 本轮 scoped 门（最终树，`bash scripts/test.sh --for-task gap-mcp-stdout-pollution-drops-strict-client --allow-thin`）：exit 0；本任务载体 `packages/quay/test/mcp-stdout-purity.test.mjs` 复取到 `PASS: 29 tool calls, 31 stdout line(s) all parsed as JSON, 4 progress line(s) redirected to stderr, and the negative control caught 1 junk line`。
- **更正 E8 的预期（实测反例，硬规则 3b）**：E8 写「在 develop 基线上逐字同红 ⇒ fan-in 的 baseline A/B 应判 exempt」，实际**没有**判 exempt，判为 `not-evaluated`（`baseline-side signatures unevaluable: no-failure-signature-lines`）。本轮读到的两条成因（`.quay/fan-in-suite-gap-mcp-stdout-pollution-drops-strict-client~wk-prod-anchor~baseline-1796877467679-525f1f.log`）：
  - 基线 worktree 无预构建 dist ⇒ `scripts/test.sh: PREBUILT_DIST_MISSING`（exit 3，无失败签名行）；
  - 且 `refresh-worktree-quay.sh` exit 3：`SNAPSHOT OVER BOUND — 775297748 bytes > REFRESH_SNAPSHOT_MAX_BYTES=536870912`。
  ⇒ 在源码检出里，「无关任务不被 develop 全树红阻塞」的第三档出口当前不可用；这是**机制事实**，不是本任务的豁免理由——本任务全程以「等 owner 落地」解阻，未放宽任何判据。

## Touches

- tasks/gap-mcp-stdout-pollution-drops-strict-client.md
- packages/quay/src/mcp-server.ts
- packages/quay/src/gate/lifecycle.ts
- packages/quay/src/action.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/test/mcp-stdout-purity.test.mjs
- plugin/scripts/agy-mcp-path-probe.ts
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/test/agy-stage1-adapter.test.mjs
- plugin/sh-census-baseline.json

## Dark axis (ADR-007)

本 workspace 的 `.quay/config.yml` 声明了 `ADR-007`，故 `ready→done` 会要求本段有读数或显式豁免。以下为**立案基线**读数（HEAD `c52ef8181`），实施轮在**本任务分支**复取一次并把两次读数一并贴进 Evidence。

- L_D plugin/scripts import graph（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`）: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 PASS

实施轮复取（分支 `task/gap-mcp-stdout-pollution-drops-strict-client`，见 Evidence E5）：

- L_D plugin/scripts import graph: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 evaluated=true PASS

本任务的改动不新增 `packages/**` 模块依赖边（只给既有函数传参数、把 `console.log` 换成注入的 sink），两轴保持 0/0。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。

## Blocker

**2026-12-10T04:38:15.511Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: goal criterion(s) name a .ts path that no longer exists — locate the carrier by what it EXPORTS (or by the production surface), do not re-pin the old directory:
- run_id：wk-prod-anchor
- session_id：049c6be6-94ad-4c27-8d5a-d8bc20befd3c

**2026-12-10T05:12:23Z — 上一轮 exited-not-landed 记录的收尾（已解阻）**

- 上一轮 suite 红（`AC-954` 点名的两个 codebuddy 探针在 develop 上不存在）已由 `gap-codebuddy-mcp-phase0-probe` 落地清除；本 worktree 已 merge develop（`4ff5b698e`），该测试 25/25 绿、scoped 门 exit 0（读数见 E9）。
- 本任务剩余唯一未勾项是 AC8（真 agy 会话，agy 429 配额）——（待外部），不是实现缺口。