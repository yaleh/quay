---
id: gap-skill-cli-fallback-hardcodes-author-repo-layout
title: skill 的 CLI 兜底硬编码作者仓 packages/ 路径，消费方必然 Cannot find module；应接既有
  resolve-quay-cli 并按 host 分档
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

`plugin/skills/quay-task-operator/SKILL.md` 与 `plugin/skills/quay-file-task/SKILL.md` 的 CLI 兜底路径硬编码了**作者仓的布局**，在消费方 workspace 里必然 `Cannot find module`：

```
quay-task-operator/SKILL.md:115   node packages/quay/bin/quay.ts task view <id> --json
quay-task-operator/SKILL.md:116   node packages/quay/bin/quay.ts task check <id> --json
quay-task-operator/SKILL.md:129   node packages/quay/bin/quay.ts task list/get/view/check ...
quay-file-task/SKILL.md:179       node packages/quay/bin/quay.ts task check <id> --json
```

**实测（`meta-cc`，2026-12-10）**：

```
$ node packages/quay/bin/quay.ts task list --json
Error: Cannot find module '/data/home/yale/work/meta-cc/packages/quay/bin/quay.ts'
$ node /home/yale/.local/share/quay/quay.js task list --json
（正常：JSON 在 stdout、banner 在 stderr）
```

这正是 agy 会话 `8ecd061d-196b-4f50-a6f7-7c1ee22c424e` 的原话（`--help` → `Cannot find module`）。

**同一份文档内部自相矛盾**：两个 SKILL.md 的第 20 行（host 表 `plugin root` 一行）已经写着正确答案——

```
| plugin root | `${CLAUDE_PLUGIN_ROOT}/…` | the package root (sibling of `.codex-plugin/`) | the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js` |
```

即 host 表说「agy 的插件根 = stable dist」，而 CLI 兜底却写作者仓的 `packages/` 路径。

**它随插件发布**：`~/.gemini/config/plugins/quay/skills/quay-task-operator/SKILL.md:115,116,129` 与 `quay-file-task/SKILL.md:179` **与 canonical 逐字相同**（已对安装副本逐行 grep 确认），因此对所有 agy 消费方成立，不只是本仓。

**关键事实——正确的解析器已经存在，但没接上**：`plugin/scripts/resolve-quay-cli.ts` 是 `docs/references/external-consumer-cli-location.md` 的参考实现（三值：`resolved` / `absent` / `not-evaluated`，exit 0/2/3，⛔ 明确拒绝回退到 PATH），实测在本机 `resolved` → `/data/home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay`（文件存在）。但：

- 它只被 `plugin/skills/init/references/host-install.md:127` 引用；**两个 operator/file-task skill 的 CLI 兜底段一次都没提到它**（`grep -rn resolve-quay-cli plugin/skills/` 只有那一行）。
- 它和我们那份契约文档**只覆盖 Claude Code**（读 `~/.claude/plugins/installed_plugins.json`）；对 agy / Codex 没有 tier 规则，`grep -n "agy\|codex" docs/references/external-consumer-cli-location.md` = 0 命中。

所以本任务不是「发明一个路径」，而是**把已有的单一事实源接到这四个调用点上**，并补齐它缺的那一档（agy/Codex 的 stable dist）。

**修法（两档，fail-closed）**：
1. **Claude Code** → `${CLAUDE_PLUGIN_ROOT}/scripts/resolve-quay-cli.ts --project "$PWD" --field cli`（既有实现，不重复造）。
2. **agy / Codex（无安装记录）** → stable dist `node ~/.local/share/quay/quay.js`；这正是第 20 行 host 表已声明的答案，且已实测在 `meta-cc` 可用。
3. **两者都不可得** → 明确报 `not-evaluated` 并停下（⛔ 不得静默退回 `packages/` 或 PATH）；否则又是一个「读不到被塑造成这里什么都没有」的 3b 违反。

### 追加分支（2026-12-10）：start-drivers 解析出的 CLI 也必须走同一张 host 表

**同一缺陷的第二个消费者。** `plugin/skills/drivers/SKILL.md` 的 host 表（第 19-20 行）与上述两个 SKILL.md 第 20 行逐字相同，而它委派的 `plugin/scripts/start-drivers.ts` 自带第四份 CLI 解析，**完全不参考** `resolve-quay-cli.ts`：

```ts
// start-drivers.ts:199
if (path.basename(dir) !== "scripts") return null;   // 安装包是 <plugin>/scripts/dist/ ⇒ 恒 null
// start-drivers.ts:234-241
const pluginRoot = opts.pluginRoot === undefined ? resolvePluginRoot(opts.env) : opts.pluginRoot;
if (pluginRoot) { const vendorJs = path.join(pluginRoot, "vendor", "quay", "dist", "quay.js"); ... }
return { argv0: "quay", args: [] };                  // 静默落 PATH
```

实测矩阵（同一个脚本、同一个 `--root`，2026-12-10）：

| 安装位置 | `vendor/quay/dist/quay.js` | `/drivers` 结果 |
|---|---|---|
| `~/.claude/plugins/cache/quay/quay/0.34.0` | 有 | 解析成功（`promotion: already running (alive)`） |
| `~/.codex/plugins/cache/quay-local/quay/0.34.0` | 无 | `argv0: quay` + `ENOENT` |
| `~/.gemini/config/plugins/quay`（agy） | 无 | `argv0: quay` + `ENOENT` |

两处独立成因，**都与本任务已定义的 host 分档直接对应**：

1. **只认 `<plugin>/scripts/`，不认安装包的 `<plugin>/scripts/dist/`。** 用合成的、**确实含** `vendor/quay/dist/quay.js` 的 `<root>/scripts/dist/` 布局验证：裸调用仍 `argv0: quay` + ENOENT，只有显式设 `CLAUDE_PLUGIN_ROOT` 才走 vendor 分支——agy 不提供该变量（在同 agy 二进制起的 tool shell 里实测 unset）。
2. **stable-dist 档在这个脚本里不存在。** 本任务 Proposal 第 2 条早已把 agy/Codex 的答案定为 `node ~/.local/share/quay/quay.js`；`start-drivers` 里没有任何代码实现它（`grep -rn "local/share/quay" packages/quay/src` 只有文档字符串与一个 MCP-args 校验器）。

**这不是本任务的重复，而是本任务漏掉的调用点**：两个 SKILL.md 的兜底命令与 `start-drivers` 的解析器是同一个问题的两个出口；若只改文档，`/drivers` 这条路径仍然 ENOENT（agy 会话 `8ecd061d-196b-4f50-a6f7-7c1ee22c424e` 的现场即如此：文档写对了，脚本仍解析不出）。

**修法**：把 `start-drivers` 的 CLI 解析改为**委托** `resolve-quay-cli.ts`（同一事实源，⛔ 不新增第五份解析器），档位与本任务已定的两档一致：Claude Code → `resolve-quay-cli.ts --field cli`（已覆盖随包 vendor）；agy/Codex → stable dist；两者都不可得 → 明确 `not-evaluated` 并停下，⛔ 不得静默落 PATH。`resolvePluginRoot` 同时容忍 `<plugin>/scripts/dist/`（向上跨过 `dist`）。

**让判定可失败（否则又是一次假绿）**：`bash plugin/scripts/agy-plugin-install.sh --verify` 对本机安装当前返回 **PASS（12/12 skills，MCP registered）**，而 `/drivers` 一条命令都跑不了；`host-parity-check.ts` 只检查被引用文件**存在**，不检查被文档化的命令**能跑**。故需给 `start-drivers` 一个只读 `--print-cli` 读数，两处 verify 各断言「每台 host 的包在该读数下解析到**存在**的文件」。

**与独立任务的关系**：start-drivers 内部更深的改动（`--print-cli` 读数、该脚本自带的解析测试改造）另立 `gap-start-drivers-installed-layout-cli-unresolvable`（todo）。本任务保留的是**CLI 事实源与调用点的一致性**：四个 SKILL 调用点 + `start-drivers` 一律经 `resolve-quay-cli.ts`，档位与 host 表逐字一致。

<!-- dedup-ref -->
**粒度裁定：本任务扩展而非新建（2026-12-10）**。`gap-start-drivers-installed-layout-cli-unresolvable` 是 start-drivers 侧的独立验收量（「脚本能启动」＋ `--print-cli` 读数），本任务是「CLI 兜底路径在消费方可达」＋「与 host 表逐字一致」。两者 Touches 交集仅 `plugin/scripts/resolve-quay-cli.ts` 一个文件，且方向相反（本任务**读**它，那条任务**改**它）。kept separate，不合并。

**粒度裁定（原始）：separate（不合并）**。`task-granularity-advice.ts --touches plugin/skills/quay-task-operator/SKILL.md --touches plugin/skills/quay-file-task/SKILL.md` 返回 `peers: [('gap-agy-skill-body-limit-remeasure-and-headroom', 'ready')]`（共享 `quay-file-task/SKILL.md`），`mentions: []`。kept separate: independent acceptance（那条 peer 的验收是「正文 ≤ agy 24000 B 上限 + references 校验」，本任务是「CLI 兜底路径在消费方可达」——两个不同的量）；peer 已是 `ready` 且即将 dispatch，此时合入会改写它已冻结的 Plan。

**预算说明**：`quay-file-task/SKILL.md` 当前 **22363 B** vs agy 上限 **24000 B**（≈1.6 KB 余量），`quay-task-operator/SKILL.md` 为 **10047 B**。本任务只做**替换**（把长路径换成「见 host 表第 20 行」的短指针 + 按 host 选择），净增字节应接近 0 或为负；若需净增，必须把说明写进 `plugin/skills/*/references/` 而不是正文，并在落地读数里贴 `wc -c` 前后值。

## AC

- [x] `grep -rn "packages/quay/bin/quay.ts" plugin/skills/` 返回空（四个站点全部替换；canonical 与安装副本都算）。
- [x] 两个 SKILL.md 的 CLI 兜底段各自给出**按 host 分档**的可执行命令：Claude Code 档走 `resolve-quay-cli.ts --field cli`，agy/Codex 档走 `node ~/.local/share/quay/quay.js`，与第 20 行 host 表逐字一致（不得再出现与 host 表矛盾的路径）。
- [x] 在**消费方** workspace（`/data/home/yale/work/meta-cc`，无 `packages/` 树）实跑 SKILL.md 现在给出的每条命令，退出码 0 且 JSON 在 stdout；把每条的实测输出与原 `Cannot find module` 对照贴进 Evidence。
- [x] 两档都不可得时命令**非零退出并报 `not-evaluated`**：用 `--project` 指向一个无安装记录的临时目录复现，断言不静默回退到 PATH 或 `packages/`。
- [x] 重跑 `bash plugin/scripts/agy-plugin-install.sh` 后读 installed 副本（`~/.gemini/config/plugins/quay/skills/`）同样为空 grep，证明发布链带上了修复，而不只是 canonical。
- [x] `wc -c` 改前/改后读数贴进 Evidence，两个 SKILL.md 均仍 ≤ 24000 B。
- [x] `plugin/scripts/start-drivers.ts` 的 CLI 解析委托 `resolve-quay-cli.ts`，不再自带第四份解析：`grep -n 'argv0: "quay"' plugin/scripts/start-drivers.ts` 返回空（⛔ 无静默 PATH 兜底分支）。
- [x] 在**安装态** agy 包上实跑：改前 `node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc` 得 `argv0: quay` + `ENOENT`（负控制），改后同一命令（**不传** `--cli`、**不设** `CLAUDE_PLUGIN_ROOT`）exit 0 且输出含 `promotion: already running (alive)` 或 `promotion: started`；两次读数并列贴进 Evidence。
- [x] `start-drivers` 提供只读 `--print-cli` 读数，`agy-plugin-install.sh --verify` 与 `host-parity-check.ts` 各自断言「该读数指向的文件真实存在」；用一个指向不存在文件的 fixture 证明该断言会 FAIL（改前两者 PASS 而 `/drivers` 不可运行 = 假绿）。

## Evidence

改前（消费方 workspace，作者仓路径）：

```
$ cd /data/home/yale/work/meta-cc && node packages/quay/bin/quay.ts task list --json
Error: Cannot find module '/data/home/yale/work/meta-cc/packages/quay/bin/quay.ts'
```

改后 —— 档 ① Claude Code（`resolve-quay-cli.ts --field cli`），在 `meta-cc` 实跑：

```
$ QUAY_CLI=$(node --experimental-strip-types <wt>/plugin/scripts/resolve-quay-cli.ts --project "$PWD" --field cli)
$ echo "$QUAY_CLI"
/data/home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay
$ "$QUAY_CLI" task list --json     → exit 0, JSON on stdout (`[ { "id": "AC118-001", … } ]`)
$ "$QUAY_CLI" task view AC118-001 --json  → exit 0, JSON on stdout
$ "$QUAY_CLI" task check AC118-001 --json → exit 0, {"gate":"none","ok":true,"reason":"terminal"}
```

改后 —— 档 ② agy/Codex stable dist，同一 workspace：

```
$ node /home/yale/.local/share/quay/quay.js task list --json    → exit 0, JSON on stdout
$ node /home/yale/.local/share/quay/quay.js task view AC118-001 --json  → exit 0
$ node /home/yale/.local/share/quay/quay.js task check AC118-001 --json → exit 0
```

两档都不可得（AC4）：

```
$ node …/resolve-quay-cli.ts --project /tmp/ac4-proj --home /tmp/ac4-home
state:    not-evaluated
reason:   no Claude Code plugin install record at /tmp/ac4-home/.claude/plugins/installed_plugins.json
          — nothing to read — and no stable dist at /tmp/ac4-home/.local/share/quay/quay.json
          (agy/Codex tier; …). ⛔ Not falling back to `quay` on PATH.
exit=3
```

字节预算（AC6）：`quay-task-operator/SKILL.md` 10047 → **11201**；`quay-file-task/SKILL.md` 20007 → **20466**（均 ≤ 24000）。

安装态 agy 包（AC5 / AC8）—— 负控制（改前 bundle）：

```
$ env -u CLAUDE_PLUGIN_ROOT PATH=/usr/bin:/bin node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc
start-drivers: quay CLI = quay
start-drivers: the quay CLI did not run successfully (spawn).
  argv0: quay
  error: ENOENT — spawnSync quay ENOENT
exit=1
```

改后（重跑 `bash plugin/scripts/agy-plugin-install.sh` 后同一命令）：

```
$ env -u CLAUDE_PLUGIN_ROOT node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc
start-drivers: quay CLI = /data/home/yale/.claude/plugins/cache/quay/quay/0.34.0/bin/quay (install-record)
promotion: already running (alive)
worker: already running (alive)
outer: already running (alive)
goal: already running (alive)
exit=0
```

`agy-plugin-install.sh --verify` 现在含新断言并通过：

```
PASS: installed: start-drivers --print-cli resolves to a file that EXISTS (…/quay/0.34.0/bin/quay)
=== RESULT: PASS (12/12 declared skills installed, MCP server registered) ===
```

`host-parity-check.ts` 两条新断言（`@static-tier always`，每个 scoped gate 都跑）：

```
PASS cli.startDriversResolves: … source-tree
PASS cli.startDriversRejectsMissingEntry: fixture --cli …/definitely-no-such-quay-cli.js ⇒ exit 3, report not-evaluated
```

## DoD

真实落地：在 `meta-cc`（一个真正没有 `packages/` 树的消费方 workspace）里，按两个 SKILL.md 现在给出的 CLI 兜底命令逐条执行，全部退出码 0 且返回真实 JSON；同时 `grep -rn "packages/quay/bin/quay.ts" plugin/skills/` 为空。证据 = 命令原文 + 实测输出 + 原 `Cannot find module` 的对照，贴进本任务 Evidence。

追加落地（2026-12-10 分支）：在**安装态** agy 包上，不传 `--cli`、不设 `CLAUDE_PLUGIN_ROOT` 跑 `start-drivers --root /data/home/yale/work/meta-cc`，exit 0；并把改前 `argv0: quay` + ENOENT 与改后读数并列贴进 Evidence（⛔ fixture 满足不算数）。

## Touches

- tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout.md
- plugin/skills/quay-task-operator/SKILL.md
- plugin/skills/quay-file-task/SKILL.md
- docs/references/external-consumer-cli-location.md
- plugin/scripts/resolve-quay-cli.ts
- plugin/scripts/start-drivers.ts
- plugin/scripts/meta-driver.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/scripts/host-parity-check.ts
- plugin/test/start-drivers.test.mjs
- plugin/test/start-drivers-cli-resolution.test.mjs
- plugin/test/start-drivers-cli-tiers.test.mjs
- plugin/test/host-parity-check.test.mjs

## Dark axis (ADR-007)

本 workspace 的 `.quay/config.yml` 声明了 `ADR-007`，故 `ready→done` 会要求本段有读数或显式豁免。以下为**实施分支上复取**的读数（本任务只改 skill 正文、契约文档与 `plugin/scripts` 的解析器，不触碰 `packages/**`）：

- L_D plugin/scripts import graph（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`）: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 PASS

新增的唯一 import 边是 `start-drivers.ts → resolve-quay-cli.ts`（同目录、无环），两轴保持 0/0。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。

## Blocker

**2026-12-10T06:21:57.267Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (682/682 files) — recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts
- run_id：wk-prod-anchor
- session_id：6b366649-b543-43f8-82b4-ccacb8f7ab25
