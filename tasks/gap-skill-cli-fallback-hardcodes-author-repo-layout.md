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

<!-- dedup-ref -->
**粒度裁定：separate（不合并）**。`task-granularity-advice.ts --touches plugin/skills/quay-task-operator/SKILL.md --touches plugin/skills/quay-file-task/SKILL.md` 返回 `peers: [('gap-agy-skill-body-limit-remeasure-and-headroom', 'ready')]`（共享 `quay-file-task/SKILL.md`），`mentions: []`。kept separate: independent acceptance（那条 peer 的验收是「正文 ≤ agy 24000 B 上限 + references 校验」，本任务是「CLI 兜底路径在消费方可达」——两个不同的量）；peer 已是 `ready` 且即将 dispatch，此时合入会改写它已冻结的 Plan。

**预算说明**：`quay-file-task/SKILL.md` 当前 **22363 B** vs agy 上限 **24000 B**（≈1.6 KB 余量），`quay-task-operator/SKILL.md` 为 **10047 B**。本任务只做**替换**（把长路径换成「见 host 表第 20 行」的短指针 + 按 host 选择），净增字节应接近 0 或为负；若需净增，必须把说明写进 `plugin/skills/*/references/` 而不是正文，并在落地读数里贴 `wc -c` 前后值。

## AC

- [ ] `grep -rn "packages/quay/bin/quay.ts" plugin/skills/` 返回空（四个站点全部替换；canonical 与安装副本都算）。
- [ ] 两个 SKILL.md 的 CLI 兜底段各自给出**按 host 分档**的可执行命令：Claude Code 档走 `resolve-quay-cli.ts --field cli`，agy/Codex 档走 `node ~/.local/share/quay/quay.js`，与第 20 行 host 表逐字一致（不得再出现与 host 表矛盾的路径）。
- [ ] 在**消费方** workspace（`/data/home/yale/work/meta-cc`，无 `packages/` 树）实跑 SKILL.md 现在给出的每条命令，退出码 0 且 JSON 在 stdout；把每条的实测输出与原 `Cannot find module` 对照贴进 Evidence。
- [ ] 两档都不可得时命令**非零退出并报 `not-evaluated`**：用 `--project` 指向一个无安装记录的临时目录复现，断言不静默回退到 PATH 或 `packages/`。
- [ ] 重跑 `bash plugin/scripts/agy-plugin-install.sh` 后读 installed 副本（`~/.gemini/config/plugins/quay/skills/`）同样为空 grep，证明发布链带上了修复，而不只是 canonical。
- [ ] `wc -c` 改前/改后读数贴进 Evidence，两个 SKILL.md 均仍 ≤ 24000 B。

## DoD

真实落地：在 `meta-cc`（一个真正没有 `packages/` 树的消费方 workspace）里，按两个 SKILL.md 现在给出的 CLI 兜底命令逐条执行，全部退出码 0 且返回真实 JSON；同时 `grep -rn "packages/quay/bin/quay.ts" plugin/skills/` 为空。证据 = 命令原文 + 实测输出 + 原 `Cannot find module` 的对照，贴进本任务 Evidence。

## Touches

- tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout.md
- plugin/skills/quay-task-operator/SKILL.md
- plugin/skills/quay-file-task/SKILL.md
- docs/references/external-consumer-cli-location.md
- plugin/scripts/resolve-quay-cli.ts

## Dark axis (ADR-007)

本 workspace 的 `.quay/config.yml` 声明了 `ADR-007`，故 `ready→done` 会要求本段有读数或显式豁免。以下为**立案基线**读数（HEAD `c52ef8181`；本任务只改 skill 正文与契约文档，不触碰 `packages/**`）。

- L_D plugin/scripts import graph（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 verdict=ok
- L_G archguard package scope（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`）: entitySccCount=0 directoryCycleCount=0，6 个 scope 全 PASS

本任务预期不改任何 import 边（`resolve-quay-cli.ts` 已存在，只是没被 skill 引用），两轴应保持 0/0；实施轮在分支上复取读数并贴回。

## Rule compliance (delivery-critical / goal_ac)

不带 `delivery-critical`，不写 `goal_ac`：当前没有覆盖该保证的活动 goal；若 owner 升级为 delivery-critical，先立案/指向活动 goal AC。
