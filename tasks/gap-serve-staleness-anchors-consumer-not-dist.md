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

## Acceptance Criteria

- [ ] AC1（负控制，改前必须红；证据=curl 输出）：在 `/data/home/yale/work/meta-cc` 起一个 serve，`GET /health` 改前得到 `evaluated:false`；改后得到 `evaluated:true` 且 `stale` 为布尔，`anchorRepo` 指向 quay 自身仓库而非消费方。
- [ ] AC2（能取假，双向；证据=两次读数）：把锚点仓库 HEAD 回退到一个早于进程启动的提交 ⇒ `stale:true`；保持在进程启动前的提交 ⇒ `stale:false`。两读数都必须 `evaluated:true`（⛔ 不能换成一个恒 false 或恒 null）。
- [ ] AC3（3b 不退化；证据=fixture 读数）：锚点仓库不存在 / 不是 git / 无相关提交三种情形各返回 `evaluated:false` + `stale:null` + 可区分的命名原因，且**不**回退成 `stale:false`。
- [ ] AC4（消费方 `/drivers` 行为改变；证据=命令+输出）：改后在 `/data/home/yale/work/meta-cc` 跑 `node <installed>/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc`，输出不再是 `health-says-not-evaluated`，而是 `(code fresh)` 或 `reload` 之一。
- [ ] AC5（无回归；证据=测试读数）：`packages/quay` 既有 serve/health 相关测试保持绿，新增上述双向用例。

## Definition of Done

- [ ] 继承标准 DoD（inherited-core 的 standard clauses 全部逐条满足，含树卫生与证据可复算）。
- [ ] 在**真实消费方**（`/data/home/yale/work/meta-cc`）取得 `evaluated:true` 的活体 `/health` 读数，并把改前 `stale:null` 与改后读数并列贴进 Evidence（硬规则 4：真实对象、非 fixture）。
- [ ] 把 AC2 的 reload 判定在真实 server 上走一遍（旧代码进程 → 新代码 → 观察到 reload 或 `code fresh`），贴进程 pid 与启动时间。

## Touches

- packages/quay/src/serve/serve.ts
- plugin/scripts/start-drivers.ts
- tasks/gap-serve-staleness-anchors-consumer-not-dist.md
