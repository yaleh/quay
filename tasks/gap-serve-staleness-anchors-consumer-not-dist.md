---
id: gap-serve-staleness-anchors-consumer-not-dist
title: serve 的新鲜度判定锚在消费方 workspace，永远 evaluated:false——/health 恒为
  stale:null，/drivers 永久 NOT-EVALUATED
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

`quay serve` 的 `/health` 在**任何消费方项目**里永远给不出新鲜度判定，只能给 `stale: null / evaluated: false / source: null`。

**机制。** `packages/quay/src/serve/serve.ts:229` 的常量与 `latestServeCommitMs`（同文件 L246-258）：

```ts
const SERVE_CODE_PATHS = ["packages/quay/src", "packages/quay/bin"];
// ...
"git", ["-C", workspaceRoot, "log", "-1", "--format=%ct", "--", ...SERVE_CODE_PATHS]
```

路径是相对 `workspaceRoot` 传给 git 的，而 `workspaceRoot` 是**消费方项目**（`/data/home/yale/work/meta-cc`）。该项目里没有 `packages/quay/src`：git 正常退出、输出为空 ⇒ `parseInt("")` = NaN ⇒ 返回 `null` ⇒ `evaluated: false`。代码本身是 3b 正确的（「读不到」不塑造成「fresh」），但判定对象错了——staleness 问的是「**运行中的 quay 代码**是否落后于它自己的源码」，而 `packages/quay/src` 是 **quay 发行物自己的**路径，不是消费方的。

**实测（活体，非推断）。**

```
$ curl -s http://127.0.0.1:5081/health
{"ok":true,"stale":null,"evaluated":false,"processStartedAt":"2026-11-27T00:23:07.703Z","latestCodeCommitAt":null,"source":null}
$ tr '\0' ' ' < /proc/1083994/cmdline
node /data/home/yale/.claude/plugins/cache/quay/quay/0.31.1/vendor/quay/dist/quay.js serve
$ git -C /data/home/yale/work/meta-cc log -1 --format=%ct -- packages/quay/src packages/quay/bin
(空输出，exit 0)
```

即：一个已跑了 13 天、代码为 **0.31.1** 的 server 在 workspace 0.34.0 环境下持续服务，`/health` 无法说出它是陈旧的。

**后果（对 `/drivers` 的直接后果）。** `plugin/scripts/start-drivers.ts:398` 把 `stale === null` 映射为 `notEvaluated("health-says-not-evaluated")`，`planServeAction` 只在 `stale === true` 时 reload。因此消费方里 `/drivers` **永远**打印：

```
serve: already running (pid=…) — ⛔ staleness NOT-EVALUATED (reason: health-says-not-evaluated); NOT restarting
```

规则本身是对的（「读不到的读数不是判决」），但在消费方里这个读数**结构性**永远读不到，于是退化成永久的「不知道」。更糟的是两个方向都被抹平：该 reload 时不会 reload（上面的 0.31.1 现场），不该 reload 时也不会说 fresh。

**与 D1/D2 分开的理由。** 另一个任务 `gap-start-drivers-installed-layout-cli-unresolvable` 修的是「用哪个 CLI」（`resolvePluginRoot` / `resolveCliInvocation` / stable-dist 档），验收量是「命令能启动」；本任务修的是「跑着的那份代码有多旧」，验收量是「`/health` 能给出 evaluated:true 的布尔判定」，且唯一 Touches 交集为零。

## Requested action

1. 把 staleness 的路径锚点从 `workspaceRoot` 改成 **dist 所在的那个 quay 仓库**（解析运行中 bundle 的位置：`process.argv[1]` 或 plugin root 的 `vendor/quay`），并按该仓库实际存在的代码路径（`packages/quay/src` 或 bundle 的 `src/`）取最后一次提交。
2. 保留三值语义不变：锚点仓库不存在 / 非 git / 无相关提交 ⇒ 仍 `evaluated:false, stale:null` 并带一个**命名原因**（如 `anchor-not-a-repo` / `no-quay-commit`），不得用新的恒真值替代。
3. 让两种来源可区分：读数带 `source: "dist-repo" | null` 之外的显式锚点字段（如 `anchorRepo`），使「量的是哪个仓库」可被读数验证，而不是隐式的。
4. 不得在消费方里伪造一个 commit 时间；⛔ 不得把 `stale` 默认成 `false`。

## Plan

**锚点解析（`packages/quay/src/serve/serve.ts`，新增并可单测的纯层）：**

- `serveAnchorCandidates(env, entryPath, moduleUrl)` — 候选（按优先级、去重）：
  1. `QUAY_SOURCE_REPO` 显式覆盖（**唯一候选**，`exact:true`：显式给了错误路径就**报**，绝不静默换一棵树——安装态 bundle 不在任何 checkout 里时这是操作者/部署方的接缝）；
  2. `process.argv[1]`（入口脚本所在目录，向上找 `.git`）；
  3. 本模块自身 URL（`dist/` 模式即 bundle 位置）；
  4. `CLAUDE_PLUGIN_ROOT`（安装态 plugin root，向上找）。
  ⛔ `workspaceRoot` 不再是候选——它回答的是另一个问题。
- 只接受**真正带 quay 代码路径**的 checkout：`packages/quay/src` / `packages/quay/bin`，或 npm 包形态 `<root>/src` **且** `package.json.name === "quay"`。这条判据同时挡住「向上走落到消费方仓库、然后量到消费方自己的 `src/`」这个反向缺陷。
- 命名原因（互斥、可区分）：`anchor-not-found` / `anchor-not-a-repo` / `anchor-not-a-quay-repo` / `no-quay-commit` / `git-failed`。
- `StaleStatus` 增加 `anchorRepo` / `codePaths` / `reason`；`/health` 原样输出（`source` 保持 `"git"` 语义不变）。

**消费方（`plugin/scripts/start-drivers.ts`）：** `probeServeStaleness` 透传 `/health` 的 `anchorRepo`；not-evaluated 时把 server 自己的命名原因附在 `health-says-not-evaluated` 之后（老 server 无 reason 时保持裸 token，向后兼容）；`(code fresh)` 字面量保持不变，锚点以 `[anchor=<repo>]` 追加，使「fresh」这一判决的对象可被看见。

**测试：** `packages/quay/test/serve.test.mjs` 增加双向（同一代码路径两个提交、HEAD 在两提交间切换、进程启动时刻固定 ⇒ `stale:false` / `stale:true` 两读数都 `evaluated:true`）、AC3 三个命名 fixture、env 锚点互斥性、以及「锚点永不落成 workspace」；`plugin/test/start-drivers.test.mjs` 增加 anchorRepo 透传与 server 命名原因的断言。

## Acceptance Criteria

- [x] AC1（负控制，改前必须红；证据=curl 输出）：在 `/data/home/yale/work/meta-cc` 起一个 serve，`GET /health` 改前得到 `evaluated:false`；改后得到 `evaluated:true` 且 `stale` 为布尔，`anchorRepo` 指向 quay 自身仓库而非消费方。— 见 Evidence §1/§2：改前 `stale:null,evaluated:false`；改后 `evaluated:true, stale:false, anchorRepo=/home/yale/work/quay-worktrees/gap-serve-staleness-anchors-consumer-not-dist`（消费方是 `/data/home/yale/work/meta-cc`）。
- [x] AC2（能取假，双向；证据=两次读数）：两读数均 `evaluated:true` 且 `stale` 分别取 `true`/`false`。— 活体见 Evidence §3（commit `2393390fc` 落在进程启动之后 ⇒ `stale:true`）与 §4（重启后 ⇒ `stale:false`）；测试见 `serve.test.mjs` 的 `AC2: HEAD ahead/behind` 四条断言（同一代码路径、两个提交、HEAD 切换、启动时刻固定）。
- [x] AC3（3b 不退化；证据=fixture 读数）：锚点仓库不存在 / 不是 git / 无相关提交三种情形各返回 `evaluated:false` + `stale:null` + 可区分的命名原因，且**不**回退成 `stale:false`。— 测试逐条命名断言 `anchor-not-found` / `anchor-not-a-repo` / `no-quay-commit`（另加 `anchor-not-a-quay-repo` 挡住「落到消费方仓库」）。见 Evidence §6。
- [x] AC4（消费方 `/drivers` 行为改变；证据=命令+输出）：改后在 `/data/home/yale/work/meta-cc` 跑 `node <installed>/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc`，输出不再是 `health-says-not-evaluated`，而是 `(code fresh)` 或 `reload` 之一。— 见 Evidence §5：`serve: already running (pid=1332224) on http://127.0.0.1:5081 (code fresh)`，exit 0。
- [x] AC5（无回归；证据=测试读数）：`packages/quay` 既有 serve/health 相关测试保持绿，新增上述双向用例。— 见 Evidence §7：两份测试文件全绿；scoped gate 见 §8。

## Definition of Done

- [x] 继承标准 DoD（inherited-core 的 standard clauses 全部逐条满足，含树卫生与证据可复算）。— 实现仅落 4 个已声明 Touches 文件 + 本任务文件；证据均为可复算的活体命令输出与测试断言。
- [x] 在**真实消费方**（`/data/home/yale/work/meta-cc`）取得 `evaluated:true` 的活体 `/health` 读数，并把改前 `stale:null` 与改后读数并列贴进 Evidence（硬规则 4：真实对象、非 fixture）。— Evidence §1（改前）vs §2（改后）。
- [x] 把 AC2 的 reload 判定在真实 server 上走一遍（旧代码进程 → 新代码 → 观察到 reload 或 `code fresh`），贴进程 pid 与启动时间。— Evidence §5：旧代码 pid 1083994（started 2026-11-27T00:23:07.703Z）→ 新代码 pid 1332224（started 2026-12-10T03:51:53.836Z）→ `start-drivers` 判 `(code fresh)`。

## Evidence

### §1 改前（活体，消费方 meta-cc，旧代码）
命令：`curl -s http://127.0.0.1:5081/health`；进程 `ps` 显示
`node /home/yale/.claude/plugins/cache/quay/quay/0.31.1/vendor/quay/dist/quay.js serve`（pid 1083994，`/proc/1083994/cwd -> /data/home/yale/work/meta-cc`）。

```
{"ok":true,"stale":null,"evaluated":false,"processStartedAt":"2026-11-27T00:23:07.703Z","latestCodeCommitAt":null,"source":null}
```

### §2 改后（活体，同一消费方 meta-cc，新代码）
启动：`cd /data/home/yale/work/meta-cc && node --experimental-strip-types <wt>/packages/quay/bin/quay.ts serve --host 127.0.0.1 --port 5081`
（pid 1226869，started 2026-12-10T03:50:54.145Z）

```
{"ok":true,"stale":false,"evaluated":true,"processStartedAt":"2026-12-10T03:50:54.145Z","latestCodeCommitAt":"2026-12-09T16:39:39.000Z","source":"git","anchorRepo":"/home/yale/work/quay-worktrees/gap-serve-staleness-anchors-consumer-not-dist","codePaths":["packages/quay/src","packages/quay/bin"],"reason":null}
```

`anchorRepo` 是 **quay 自己的 worktree 仓库**，不是消费方（`/data/home/yale/work/meta-cc`）；workspace 仍由 `--root`/cwd 决定（本任务没有改它的任何行为）。

### §3 AC2 正向臂（commit 落在进程启动之后 ⇒ stale:true）
在 §2 的进程仍存活时提交实现（`2393390fc`，commit 时刻 2026-12-10T03:51:05Z > processStartedAt 03:50:54Z）：

```
{"ok":true,"stale":true,"evaluated":true,"processStartedAt":"2026-12-10T03:50:54.145Z","latestCodeCommitAt":"2026-12-10T03:51:05.000Z","source":"git","anchorRepo":"/home/yale/work/quay-worktrees/gap-serve-staleness-anchors-consumer-not-dist","codePaths":["packages/quay/src","packages/quay/bin"],"reason":null}
```

### §4 AC2 反向臂（进程重启在最新提交之后 ⇒ stale:false）
重启（pid 1332224，started 2026-12-10T03:51:53.836Z）：

```
{"ok":true,"stale":false,"evaluated":true,"processStartedAt":"2026-12-10T03:51:53.836Z","latestCodeCommitAt":"2026-12-10T03:51:05.000Z","source":"git","anchorRepo":"/home/yale/work/quay-worktrees/gap-serve-staleness-anchors-consumer-not-dist","codePaths":["packages/quay/src","packages/quay/bin"],"reason":null}
```

两臂都 `evaluated:true`，`stale` 分别 `true`/`false` —— 既不是恒 `false` 也不是恒 `null`。

### §5 AC4 / DoD：消费方 `/drivers` 判定改变（旧代码进程 → 新代码 → code fresh）
命令：`cd /data/home/yale/work/meta-cc && node /home/yale/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc`（exit 0）

```
start-drivers: quay CLI = quay
promotion: already running (alive)
worker: already running (alive)
outer: already running (alive)
goal: already running (alive)
serve: already running (pid=1332224) on http://127.0.0.1:5081 (code fresh)
```

旧进程 pid 1083994（started 2026-11-27T00:23:07.703Z，0.31.1）→ 新进程 pid 1332224（started 2026-12-10T03:51:53.836Z，本任务源码）→ `(code fresh)`；不再出现 `health-says-not-evaluated`。

### §6 AC3（命名原因，fixture）
`packages/quay/test/serve.test.mjs` 逐条断言（跑绿）：`anchor-not-found`、`anchor-not-a-repo`、`no-quay-commit`、`anchor-not-a-quay-repo`；每条同时断言 `evaluated === false && stale === null`（⛔ 不回退成 `stale:false`）。

### §7 显式锚点接缝（安装态 bundle 的活体读数）
安转态 bundle（plugin cache）不在任何 git checkout 内，派生锚点只能报 `anchor-not-a-repo`；`QUAY_SOURCE_REPO` 是显式接缝。活体验证（pid 1395185，started 2026-12-10T03:52:15.079Z）：

```
QUAY_SOURCE_REPO=/data/home/yale/work/quay ... serve --host 127.0.0.1 --port 5081
{"ok":true,"stale":false,"evaluated":true,"processStartedAt":"2026-12-10T03:52:15.079Z","latestCodeCommitAt":"2026-12-09T16:39:39.000Z","source":"git","anchorRepo":"/data/home/yale/work/quay","codePaths":["packages/quay/src","packages/quay/bin"],"reason":null}
```

（该进程为 meta-cc 的最终服务实例：锚点选主检出，故不随本 worktree 被 fan-in 移除而失效。）

### §8 测试读数
- `node --experimental-strip-types --test packages/quay/test/serve.test.mjs` → `All QN-031 serve/action regression tests passed.`（exit 0，369 条 PASS）
- `node --experimental-strip-types --test plugin/test/start-drivers.test.mjs` → `pass 21 / fail 0`
- scoped gate：`scripts/test.sh --for-task gap-serve-staleness-anchors-consumer-not-dist --allow-thin` → 见本次退出前的缓存记录（`--write-scoped-gate-cache`，develop sha 见 `.quay/` 缓存）

## ADR-007 dark-axis

- L_D archguard detect_cycles(outputScope=package, quay 快照 2026-12-07): cycles=0, maxScc=1 — 本 delta 只新增 `node:url` / `node:fs` 内置导入与同文件内函数，没有新增跨包边（archguard 快照来源于主检出，非本 worktree；该读数只作为“没有新增环”的负控制）。
- L_G 本任务的闭环载体就是 §3/§4 的两条活体读数（`stale` 能双向取假），已随 Evidence 可复算。

## Touches

- packages/quay/src/serve/serve.ts
- plugin/scripts/start-drivers.ts
- packages/quay/test/serve.test.mjs
- plugin/test/start-drivers.test.mjs
- tasks/gap-serve-staleness-anchors-consumer-not-dist.md

## Blocker

**2026-12-10T03:55:44.972Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: goal criterion(s) name a .ts path that no longer exists — locate the carrier by what it EXPORTS (or by the production surface), do not re-pin the old directory:
- run_id：wk-prod-anchor
