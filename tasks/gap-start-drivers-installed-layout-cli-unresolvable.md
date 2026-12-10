---
id: gap-start-drivers-installed-layout-cli-unresolvable
title: start-drivers 在安装态必然 ENOENT——resolvePluginRoot 只认 <plugin>/scripts/ 而安装包是
  <plugin>/scripts/dist/，且文档承诺的 stable-dist 兜底无实现
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Finding

`/quay:drivers` 在**安装态**（非开发检出）的 quay 上必然失败。实测矩阵（同一个脚本、同一个 workspace root，2026-12-10）：

| 安装位置 | `vendor/quay/dist/quay.js` | 结果 |
|---|---|---|
| `~/.claude/plugins/cache/quay/quay/0.34.0` | 有 | 解析成功 → `promotion: already running (alive)` |
| `~/.codex/plugins/cache/quay-local/quay/0.34.0` | 无 | `argv0: quay` + `ENOENT` |
| `~/.gemini/config/plugins/quay`（agy） | 无 | `argv0: quay` + `ENOENT` |

**缺陷 1 — `resolvePluginRoot` 对安装布局结构性失明。** `plugin/scripts/start-drivers.ts:199`：

```ts
if (path.basename(dir) !== "scripts") return null; // not the <plugin-root>/scripts/ layout
```

每个安装包携带的入口是 `scripts/dist/start-drivers.js`，`path.dirname` = `dist` ⇒ 返回 `null` ⇒ `resolveCliInvocation` 的 vendor 分支（同文件 L236）被整段跳过，落到裸 `quay`（PATH），而安装流程从不把 `quay` 放进 PATH。

**已用合成 plugin root 证明该分支不可达**：造一个**确实含** `vendor/quay/dist/quay.js` 的 `<root>/scripts/dist/` 布局，裸调用仍得 `argv0: quay` + ENOENT；只有显式设 `CLAUDE_PLUGIN_ROOT=<root>` 才解析到 vendor。agy 不提供该变量（在同 agy 二进制起的 tool shell 里实测 unset）。

为什么既有验收没抓到：`tasks/gap-start-drivers-cli-resolve-blind-to-vendor-layout-and-swallows-enoent.md`（done）的 AC2 把**伪 plugin root 当参数喂给** `resolveCliInvocation`，等于先把答案给它再检查它——派生路径（`opts.pluginRoot` 省略时的真实路径）从未被断言。这不是回归，是被测试形状固定住的缺陷。

**缺陷 2 — 文档承诺的 stable-dist 兜底没有实现。** `plugin/skills/drivers/SKILL.md:19-20` 的 host 表已声明 agy/Codex 的答案：「the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js`」。但 `grep -rn "local/share/quay" packages/quay/src` 只命中一处文档字符串（`init/delivery-surface.ts:569`）与一个**校验器**（`codex-plugin-package.ts:368` 只检查 MCP args 是否以该前缀开头）；没有代码去解析它。agy 安装包本身不含 `vendor/`（`ls ~/.gemini/config/plugins/quay` = `mcp_config.json plugin.json scripts skills`）。同时 `agy-plugin-install.sh:24` 明确写着「stable dist is never an agy plugin root」——这个设计决定使 agy 既无随包 CLI、又无兜底，两者叠加即必然 ENOENT。

**为什么 gate 全绿。** `bash plugin/scripts/agy-plugin-install.sh --verify` 对本机安装返回 **PASS（12/12 skills，MCP registered）**，而 `/drivers` 一条命令都跑不了。`plugin/scripts/host-parity-check.ts` 没有任何一条断言「这个包能否真的启动 CLI」——它只检查被引用的运行时文件**存在**，不检查被文档化的命令**能跑**。

**现场后果（agy 会话 8ecd061d-196b-4f50-a6f7-7c1ee22c424e 原话）。** `/drivers` 首跑 exit 1，诊断只有 ENOENT；改传 `--cli /home/yale/.local/share/quay/quay.js` 才 exit 0。该会话把根因记为「CLI 不在 PATH」——那只是链条末端。

## Requested action

1. `resolvePluginRoot` 容忍 `<plugin>/scripts/dist/`（向上跨过 `dist`），保留 `CLAUDE_PLUGIN_ROOT` 优先；`<root>` 无 `packages/quay` 时按第 2 条兜底，不得静默落 PATH。
2. 把 stable dist 做成**代码**而不是散文：复用既有 `plugin/scripts/resolve-quay-cli.ts`（三值 resolved / absent / not-evaluated，⛔ 已拒绝回退 PATH），为 agy/Codex 补 `~/.local/share/quay/quay.js` 这一档；`start-drivers` 经它取 CLI，不新造第五份解析器。
3. 让判定可失败：给 `start-drivers` 一个只读 `--print-cli` 读数，`agy-plugin-install.sh --verify` 与 `host-parity-check.ts` 各自断言「每台 host 的包在该读数下解析到**存在**的文件」。
4. 档位顺序必须与既有实现一致：显式 `--cli` > dev 源码树 > plugin vendor > stable dist > 报 not-evaluated 并停下。

## Acceptance Criteria

- [x] AC1（负控制，改前必须红；证据=命令+输出）：在当前 agy 安装包上裸跑 `node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --root <third-party>` 得到 `argv0: quay` + `ENOENT`；改后同一命令解析到存在的 CLI 路径（`--print-cli` 读数 + 随后的真实启动读数）。
- [x] AC2（走派生路径，不是喂参数；证据=测试文件+红/绿读数）：新增测试在一个**不含** `packages/quay`、**含** `vendor/quay/dist/quay.js` 的 `<root>/scripts/dist/start-drivers.js` 布局上调用 `resolveCliInvocation(root)`（**不传** `opts.pluginRoot`、**不设** `CLAUDE_PLUGIN_ROOT`），断言返回 vendor 绝对路径；把 `basename(dir) !== "scripts"` 这行还原为改前形态时该测试必须红。
- [x] AC3（stable dist 档，证据=实测输出）：在一个既无 `vendor/quay` 又无 PATH `quay` 的临时 plugin root 上，`resolve-quay-cli.ts` 对 agy/Codex 返回 `resolved` 且指向 `~/.local/share/quay/quay.js`（真实存在）；把该文件移走时返回 `not-evaluated`/`absent` 且**非零退出**，不得回退 PATH。
- [x] AC4（gate 能变红，证据=两处 verify 的前后读数）：`agy-plugin-install.sh --verify` 与 `host-parity-check.ts` 各新增一条 CLI 可启动断言；在一个解析结果指向不存在文件的 fixture 下判定必须为 FAIL（改前两者对本机 PASS 而 `/drivers` 不可运行，即假绿）。
- [x] AC5（消费方实跑，证据=命令+输出）：在 `/data/home/yale/work/meta-cc` 里不传 `--cli` 跑 `node <installed>/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc`，exit 0 且输出含 `promotion: already running (alive)` 或 `promotion: started`。

## Definition of Done

- [x] 继承标准 DoD（inherited-core 的 standard clauses 全部逐条满足，含树卫生与证据可复算）。
- [x] 在**真实消费方**（`/data/home/yale/work/meta-cc`，非 fixture）不传 `--cli` 完成一次 `/drivers` 等价调用，exit 0；读数贴进 Evidence。
- [x] 改前/改后三包矩阵（Claude Code / Codex / agy）读数对照贴进 Evidence，三包行为不再取决于是否带 `vendor/`。

## Dark axis (ADR-007)

本任务只改 `plugin/scripts` 的解析器/门、`plugin/test` 与一份契约文档，不触碰 `packages/**`。两轴均为**实施后在工作树上复取**的读数：

L_D plugin/scripts import graph (`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`): valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok

L_G archguard package scope (`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`): entitySccCount=0 directoryCycleCount=0，6 个 scope 全 evaluated=true，PASS

新增的 import 边只有 `start-drivers.ts → resolve-quay-cli.ts`（同目录、无环），两轴保持 0/0。

## Evidence

**实现来源（dedup，不另造第二份）**：同一机制已在并行分支 `task/gap-skill-cli-fallback-hardcodes-author-repo-layout`（commit `0673eea7b`）实现并通过单测；本任务采用**同一实现**（取其代码/契约文档/测试，不重写），该分支自己的两个 `SKILL.md` 文档改动仍留在它自己的分支。本任务新增了 AC2 / AC3 两条先前**不存在**的可失败臂。

### AC1 — 负控制（改前红 / 改后绿；同一个 `<plugin>/scripts/dist/` 安装布局；无 `CLAUDE_PLUGIN_ROOT`；PATH 里无 `quay`）

改前（0.34.0 安装包 = 本任务报告时的实际入口；`env -i` 只保留最小 PATH）：

```
$ node ~/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/start-drivers.js --root /tmp/ac-sdr-installed/ws --serve-timeout 500
start-drivers: quay CLI = quay
start-drivers: the quay CLI did not run successfully (spawn).
  argv0: quay
  error: ENOENT — spawnSync quay ENOENT
exit=1
```

改后（agy 安装包 `~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js`；与本工作树 `plugin/scripts/dist/start-drivers.js` **byte-identical**，`cmp` 通过）：

```
$ node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --print-cli --json --root /tmp/ac-sdr-installed/ws
start-drivers: quay CLI = /home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay (install-record)
{"state":"resolved","entry":"/home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay","argv0":"…","args":[],
 "source":"install-record","entryExists":true,"root":"/tmp/ac-sdr-installed/ws"}
exit=0
```

同一入口、同一个包，但家目录里**没有安装记录**（= 一台只有 agy/Codex 的机器）⇒ 走 tier②：

```
start-drivers: quay CLI = /tmp/ac-sdr-installed/home-agy-only/.local/share/quay/quay.js (stable-dist)
{"state":"resolved",…,"source":"stable-dist","entryExists":true}
exit=0
```

真实启动读数见 AC5（同一安装包、真实消费方、exit 0）。

### AC2 — 派生路径，不喂参数

测试：`plugin/test/start-drivers-cli-tiers.test.mjs` → `AC2 — a <root>/scripts/dist/ package with no packages/ derives <root> and resolves its OWN vendor bundle`。fixture 里 `CLAUDE_PLUGIN_ROOT` 为空、`opts.pluginRoot` 不由人给出：plugin root 由**被测函数**从 fixture 入口自身的路径派生。

绿：

```
$ node --no-warnings --experimental-strip-types --test --test-name-pattern="AC2" plugin/test/start-drivers-cli-tiers.test.mjs
✔ AC2 — …    ℹ pass 1    ℹ fail 0
```

红（把 `resolvePluginRoot` 还原为改前形态：`const dir = path.dirname(path.resolve(scriptPath));`，去掉 `while (basename(dir) === "dist")`）：

```
✖ AC2 — …
  AssertionError [ERR_ASSERTION]: the derivation must climb out of the build-output dir (`scripts/dist/`)
ℹ pass 0    ℹ fail 1
```

还原后复跑绿（同上的 `pass 1`）。

### AC3 — stable dist 档 + 移走必须变红

```
$ node -e 'import("<repo>/plugin/scripts/resolve-quay-cli.ts").then(m=>console.log(JSON.stringify(m.resolveStableDist("/home/yale"))))'
{"path":"/home/yale/.local/share/quay/quay.js","exists":true,"executable":true}

# 无 vendor、PATH 无 quay、无安装记录（agy/Codex 的机器形）⇒ resolved
$ env -i HOME=/tmp/ac-sdr-matrix/home PATH=… node <repo>/plugin/scripts/resolve-quay-cli.ts \
    --project /tmp/ac-sdr-matrix/claude/ws --home /tmp/ac-sdr-matrix/home --field cli
/tmp/ac-sdr-matrix/home/.local/share/quay/quay.js          exit=0

# 把该文件移走 ⇒ 不是 resolved，且非零退出，且不回退 PATH
state:    not-evaluated
reason:   … no stable dist at /tmp/ac-sdr-matrix/home/.local/share/quay/quay.js (agy/Codex tier; …).
          ⛔ Not falling back to `quay` on PATH.
exit=3
```

同一性质也由测试 `AC3 — stable dist present ⇒ resolved; MOVE IT AWAY ⇒ not-evaluated + exit 3, and a `quay` on PATH is never substituted` 固定：PATH 首位放一个会打印 `FAKE-QUAY-FROM-PATH` 的假 `quay`，断言输出里**不出现**该标记。

### AC4 — 两处 gate 都能变红

改前（develop）：`git show develop:plugin/scripts/host-parity-check.ts | grep -c 'startDriversResolves|print-cli'` = `0`；`git show develop:plugin/scripts/agy-plugin-install.sh | grep -c 'print-cli|judge_cli_startable'` = `0` —— 两条「CLI 能不能跑」的断言都不存在，而 `--verify` 对本机返回 PASS（即 Finding 记录的假绿）。

改后 `agy-plugin-install.sh --verify`：

```
PASS: installed: start-drivers --print-cli resolves to a file that EXISTS (/home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay)
=== RESULT: PASS (12/12 declared skills installed, MCP server registered) ===   exit=0
```

负控制（fixture 家目录里安装包内容相同，只把 `scripts/dist/start-drivers.js` 换成**解析结果指向不存在文件**的读数）：

```
FAIL: installed: start-drivers --print-cli did not resolve to an existing file (exit 0, state=resolved, entry=/nonexistent/quay-cli.js) — /drivers would ENOENT
=== RESULT: FAIL (2 failed reading(s)) ===   exit=1
```

改后 `host-parity-check.ts`：

```
PASS cli.startDriversResolves: start-drivers resolves to <repo>/packages/quay/bin/quay.ts (exists=true, source source-tree)
PASS cli.startDriversRejectsMissingEntry: fixture --cli <repo>/.quay/definitely-no-such-quay-cli.js ⇒ exit 3,
     report not-evaluated, named entry exists=false
=== RESULT: COMPATIBLE (exit 0) ===
```

第二条就是「解析结果指向不存在文件」的持续负控制：该读数必须 `not-evaluated`（exit 3），⛔ 不许报 resolved。

### AC5 — 真实消费方（`/drivers` 等价调用，不传 `--cli`）

```
$ cd /data/home/yale/work/meta-cc && node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js \
    --root /data/home/yale/work/meta-cc --serve-timeout 8000
start-drivers: quay CLI = /home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay (install-record)
promotion: already running (alive)
worker: already running (alive)
outer: already running (alive)
goal: already running (alive)
serve: already running (pid=3058047) — ⛔ staleness NOT-EVALUATED (reason: health-says-not-evaluated); NOT restarting
exit=0
```

（四个 kind 与 serve 本就活着 ⇒ 本次调用只做幂等读取，未新起任何进程。）

### DoD — 改前 / 改后三包矩阵

同一 fixture 布局（`<pkg>/scripts/dist/start-drivers.js`），无 `CLAUDE_PLUGIN_ROOT`、PATH 无 `quay`、家目录无安装记录；改前用 0.34.0 的 bundle，改后用本工作树构建的 bundle：

| 安装包 | 自带 `vendor/quay/dist/quay.js` | 改前 | 改后 |
|---|---|---|---|
| Claude Code | 有 | `argv0: quay` + ENOENT，exit 1 | `source=plugin-vendor` → `<pkg>/vendor/quay/dist/quay.js`，entryExists=true，exit 0 |
| Codex | 无 | `argv0: quay` + ENOENT，exit 1 | `source=stable-dist` → `…/.local/share/quay/quay.js`，entryExists=true，exit 0 |
| agy | 无 | `argv0: quay` + ENOENT，exit 1 | `source=stable-dist` → `…/.local/share/quay/quay.js`，entryExists=true，exit 0 |

⇒ 改后三包都解析到**存在**的文件；结果取决于该包自己带不带 `vendor/`（带 ⇒ 用包内 bundle，不带 ⇒ 用 stable dist），不再取决于有没有人把 `quay` 放进 PATH。

### 落地前的静态门修复（2026-12-10 第二轮）

第一轮 `exited-not-landed` 的表因是 `step=suite: incomplete suite (682/682 files)`——它的真正原因是**静态检查在测试开跑前就红了**（`reason:"static-check"`，`terminalFiles:0`，39 秒），三条：`kernel-sibling-resolution-check`、`checker-mutation-check`、`checker-mutation-check-changed`。两条都是本任务新增的 `cli.startDriversResolves` 检查带来的，逐条修：

1. `kernel-sibling-resolution-check`：`host-parity-check.ts` 里 `path.join(ROOT, 'plugin', 'scripts', 'start-drivers.ts')` 被判 P2 target-root。这里 root 锚点是**判据本身**（本 checker 判的是「被 `--root` 指名的那个仓库为自己的 host 装了什么」，改成 sibling 相对路径就会永远解析 quaray 自己的树、对该仓库永不变红），故按该 checker 自带的 `kernel-sibling-dev-tree-only:` 豁免（理由随行）落地，而不是削弱判据。
2. `checker-mutation-check`（whole-store + change-tier）：`host-parity-check` 的 mutation case 因检查 9 变成 `always-red` —— fixture 里没有 `plugin/scripts/start-drivers.ts`，读数是 `NOT-EVALUATED`(exit 3)，baseline 永远不可能绿。修法：fixture 写出一个遵守 `--print-cli` 读数契约的 stub，并新增第 5 条臂（stub 的默认 entry 指向不存在的文件 ⇒ `cli.startDriversResolves` 必须 RED 且 detail 报 `exists=false`；还原 ⇒ 绿）。

复跑读数：`kernel-sibling-resolution-check` PASS（551 files, 0 naive）；`checker-mutation-check.sh --check-changed` PASS（carriers=1, stayed-green=0, always-red=0）；`host-parity-check.sh` mutation case exit 0（五条臂全绿）。

### suite 红修复（2026-12-10 第三轮）：CLI-startable 门改为「包自身主张」派生

上一轮 suite 红的两条（`plugin/test/agy-stage1-adapter.test.mjs` 的 E13/E14）根因：`judge_cli_startable` **无条件**要求 `scripts/dist/start-drivers.js`。

- E13：fixture 的 bundle 是 `// synthetic bundle` 注释桩 ⇒ `--print-cli` exit 0 但无读数 ⇒ unreadable ⇒ 红；
- E14：手工构造的最小安装包本来就不带该 bundle（它的技能体也不引用它）⇒ 一个从未声称 `/drivers` 可跑的包被判失败 ⇒ 红。

修法（硬规则 5b「推导而非清单」）：门只判**包自己的技能体点名了该入口**的情形——`published_refs "$pkg" | grep -qxF scripts/dist/start-drivers.js`；无主张是**关于包的事实**（空集上谓词恒真），记 `note`，⛔ 不升成 NOT-EVALUATED（否则每个不带该入口的包都 exit 3）。E13 fixture 的合成入口改为回答读数契约（exit 0 + `state:"resolved"` + 存在的 `entry`）。

负控制（本机，同一 `--verify`，同一最小安装包）：

```
=== ARM 1: 读数指向不存在文件 ===
FAIL: installed: start-drivers --print-cli did not resolve to an existing file (exit 0, state=resolved, entry=--print-cli) — /drivers would ENOENT
FAILED: installed: start-drivers --print-cli did not resolve to an existing file …
=== RESULT: FAIL (1 failed reading(s)) ===   exit=1
=== ARM 2: 包体不引用该入口 ===
note: installed: the skill bodies name no scripts/dist/start-drivers.js — the CLI readout does not apply
（不产生 FAIL）
```

复跑：`node --test plugin/test/agy-stage1-adapter.test.mjs` ⇒ `tests 41 pass 41 fail 0`。

Touches 随之加入 `plugin/test/agy-stage1-adapter.test.mjs`（该 fixture 的合成 bundle 契约是新增门的直接消费面）。

### 观察（既存缺陷，不在本任务范围，未修）

`resolve-quay-cli.ts` 的 direct-entry guard 用 `path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)` 比较两侧。当入口经 `/home` → `/data/home` 符号链接路径调用时（本仓库 worktree 的路径形），`import.meta.url` 是真路径而 `argv[1]` 是调用者拼的路径 ⇒ guard 不成立 ⇒ 进程**零输出且 exit 0**（与「resolved」同形，硬规则 3b）。测试与生产调用点都用真路径，本任务未触发；已作为独立缺陷留待立案。

## Touches

- plugin/scripts/start-drivers.ts
- plugin/scripts/resolve-quay-cli.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/meta-driver.ts
- plugin/scripts/checker-mutation-cases/host-parity-check.sh
- plugin/test/start-drivers-cli-resolution.test.mjs
- plugin/test/start-drivers-cli-tiers.test.mjs
- plugin/test/start-drivers.test.mjs
- plugin/test/host-parity-check.test.mjs
- plugin/test/agy-stage1-adapter.test.mjs
- docs/references/external-consumer-cli-location.md
- tasks/gap-start-drivers-installed-layout-cli-unresolvable.md

## Blocker

**2026-12-10T06:59:13.012Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: a complete assembled package must install cleanly:
- run_id：wk-prod-anchor
- session_id：39b5d4b8-9bf0-4d21-a87b-dc15d316f717
- 已修复（第三轮，见 Evidence「suite 红修复」）：`judge_cli_startable` 的适用性改由包自身技能体派生 + fixture 合成入口遵守读数契约；两条红已复跑为绿。
