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

- [ ] AC1（负控制，改前必须红；证据=命令+输出）：在当前 agy 安装包上裸跑 `node ~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js --root <third-party>` 得到 `argv0: quay` + `ENOENT`；改后同一命令解析到存在的 CLI 路径（`--print-cli` 读数 + 随后的真实启动读数）。
- [ ] AC2（走派生路径，不是喂参数；证据=测试文件+红/绿读数）：新增测试在一个**不含** `packages/quay`、**含** `vendor/quay/dist/quay.js` 的 `<root>/scripts/dist/start-drivers.js` 布局上调用 `resolveCliInvocation(root)`（**不传** `opts.pluginRoot`、**不设** `CLAUDE_PLUGIN_ROOT`），断言返回 vendor 绝对路径；把 `basename(dir) !== "scripts"` 这行还原为改前形态时该测试必须红。
- [ ] AC3（stable dist 档，证据=实测输出）：在一个既无 `vendor/quay` 又无 PATH `quay` 的临时 plugin root 上，`resolve-quay-cli.ts` 对 agy/Codex 返回 `resolved` 且指向 `~/.local/share/quay/quay.js`（真实存在）；把该文件移走时返回 `not-evaluated`/`absent` 且**非零退出**，不得回退 PATH。
- [ ] AC4（gate 能变红，证据=两处 verify 的前后读数）：`agy-plugin-install.sh --verify` 与 `host-parity-check.ts` 各新增一条 CLI 可启动断言；在一个解析结果指向不存在文件的 fixture 下判定必须为 FAIL（改前两者对本机 PASS 而 `/drivers` 不可运行，即假绿）。
- [ ] AC5（消费方实跑，证据=命令+输出）：在 `/data/home/yale/work/meta-cc` 里不传 `--cli` 跑 `node <installed>/scripts/dist/start-drivers.js --root /data/home/yale/work/meta-cc`，exit 0 且输出含 `promotion: already running (alive)` 或 `promotion: started`。

## Definition of Done

- [ ] 继承标准 DoD（inherited-core 的 standard clauses 全部逐条满足，含树卫生与证据可复算）。
- [ ] 在**真实消费方**（`/data/home/yale/work/meta-cc`，非 fixture）不传 `--cli` 完成一次 `/drivers` 等价调用，exit 0；读数贴进 Evidence。
- [ ] 改前/改后三包矩阵（Claude Code / Codex / agy）读数对照贴进 Evidence，三包行为不再取决于是否带 `vendor/`。

## Touches

- plugin/scripts/start-drivers.ts
- plugin/scripts/resolve-quay-cli.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/agy-plugin-install.sh
- plugin/test/start-drivers-cli-resolution.test.mjs
- tasks/gap-start-drivers-installed-layout-cli-unresolvable.md
