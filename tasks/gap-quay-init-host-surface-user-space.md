---
id: gap-quay-init-host-surface-user-space
title: quay init 宿主交付面改为 user-space 模型（不写项目级 MCP / approval）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
  - gap-host-skills-single-source
---
## Proposal

quay init 目前在消费项目落 .codex/config.toml 并写 [mcp_servers.quay]（含 command/args + default_tools_approval_mode）。这与 2026-12-07 决策冲突：MCP server 应由用户级插件提供；本机当前不使用 approval 键；其它项目统一 release。现有消费项目因此出现指向 Claude 0.31.1 缓存或不存在相对路径的第二 server 定义，且 create-if-absent 永不收敛。

## Plan

1. 消费项目：quay init 不再写 [mcp_servers.quay]，也不写 default_tools_approval_mode。
2. 闭集：.codex/config.toml 从 CLOSED_SET 移除（或改 comment-only，建议移除），同步更新 quay-init-closure-assertion、测试与文档。
3. 生成 AGENTS.md：说明 MCP 由用户级插件提供；补 agy 段与 / 调用语法；.agents/skills 改为“agy workspace 回退，默认空”。
4. printInstallSteps 分三节：Claude / Codex / agy；检测已安装状态，避免重复安装。
5. 本仓 .codex/config.toml：改为 plugin/vendor/quay/dist/quay.js + cwd，删除 approval 键。
6. .agents/skills：保留目录；新增 quay init --agents-skills 开发开关（写符号链接，默认不写）。

## AC

- [x] 在 fixture 上 quay init 后，.codex/config.toml 不存在或没有 [mcp_servers.quay]；host-doctor 的 codex.consumerProjectMcp 通过。
- [x] printInstallSteps 输出含三宿主各自的安装命令与检测步骤。
- [x] 本仓 .codex/config.toml 的 args[0] = plugin/vendor/quay/dist/quay.js，无 default_tools_approval_mode；host-doctor --host codex 的 dev 检查通过。
- [x] 闭集测试、quay-init-closure-assertion 与相关文档同步更新；旧断言不残留。
- [x] --agents-skills 只在显式传入时写符号链接，默认不写。

## DoD

新项目不再获得项目级 MCP 定义或 approval 键；三宿主安装步骤由 init 打印；本仓 Codex dogfood 跑 vendored dist；doctor 对消费项目与 dev 仓均按新策略判绿。

## Evidence

实施：`packages/quay/src/init.ts` 删除 `generateCodexConfigToml`，`writeCodexTrioIfAbsent` → `writeHostGuideIfAbsent`（只写 `.agents/skills/` + `AGENTS.md`，`--agents-skills` 才建符号链接）；`delivery-surface.ts` 的 `CLOSED_SET_ITEMS` 去掉 `.codex/config.toml`；`printInstallSteps` 分三节；CLI 新增 `--agents-skills`。构建：`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（fan-in `ensurePrebuiltDist` 的同一三步）。

### AC1 — fixture 上 init 不落项目级 MCP；doctor 的 consumerProjectMcp 通过

```
$ node --experimental-strip-types packages/quay/bin/quay.ts init --root <fixture> --plugin-root <wt>/plugin --test-command true --auto-commit-skip
init-exit=0
$ find <fixture> -maxdepth 3
<fixture>/.claude/{launch.settings.json,settings.json} <fixture>/.gitignore <fixture>/.quay/{config.yml,profiles.yml} <fixture>/.agents/skills <fixture>/AGENTS.md <fixture>/tasks <fixture>/goals
$ test -e <fixture>/.codex/config.toml  ⇒ NO (absent)

$ node --experimental-strip-types plugin/scripts/host-doctor.ts --workspace <fixture> --home <fresh-home> --host codex --json
not-evaluated  codex.workspaceConfig — no <fixture>/.codex/config.toml (relies on the user-level plugin; allowed)
passed         codex.consumerProjectMcp — no <fixture>/.codex/config.toml — the consumer re-declares no server; the user-level plugin supplies it
```

（`consumerProjectMcp` 原本在“无表”时**根本不输出**，与“没查”同形；本任务把它改成显式 `passed`，硬规则 3b。）

### AC2 — printInstallSteps 三宿主安装命令 + 检测步骤

`printInstallSteps({homeDir:<fresh>})` 实测输出三节：`── 1. Claude Code ──`（沿用 step-0 读 installed_plugins.json 的 present/absent/not-evaluated 三态）、`── 2. Codex ──`（`codex mcp list | grep -q '^quay'` 检测 → `codex-mcp-sync.sh --install-only` + `codex-plugin-install.sh` → `codex-stage1-selfcheck.sh`）、`── 3. agy (Google Antigravity CLI) ──`（`agy mcp list | grep -Eq '^quay[[:space:]]'` 检测 → `codex-mcp-sync.sh --install-only` + `agy mcp add quay node \"$HOME/.local/share/quay/quay.js\" mcp` → `agy-stage1-selfcheck.sh`）。三节各自先检测、避免重复注册；Codex/agy 节不出现 project/local scope 配方（`init-install-steps-user-scope` 6 条断言仍绿）。

### AC3 — 本仓 dogfood config + doctor dev 检查

`.codex/config.toml`：

```
[mcp_servers.quay]
command = "node"
args = ["plugin/vendor/quay/dist/quay.js", "mcp"]
cwd = "."
```

无 `default_tools_approval_mode`；`cwd="."` 为相对锚点（tracked config 不能写绝对路径，2026-11-02 CI 事故）。`host-doctor.ts --host codex --json`（worktree=dev workspace）：

```
passed  codex.workspaceApproval — no default_tools_approval_mode (2026-12-07 decision)
passed  codex.devWorkspaceMcpSource — dev workspace spawns plugin/vendor/quay/dist/quay.js
passed  codex.devWorkspaceCwd — cwd=. resolves to <worktree>
```

（该宿主整体 verdict 仍 `incompatible`，唯一红是 `codex.installedSkillsMatch`：本机用户级 Codex marketplace 包缺 `quay-recover-dispatch`，属宿主安装状态读数，不是本任务的 dev 检查。）

### AC4 — 闭集/断言/文档同步，旧断言不残留

```
$ node --experimental-strip-types plugin/scripts/quay-init-closure-assertion.ts --gate --root <wt>
PASS: quay-init laydown is within the closed set (6 file(s), zero extension-file copies) and the failure path reports all 9 closed-set items
```

旧断言清点并更新：`packages/quay/test/init.test.mjs`（三件套/config 生成器/approval 三组 → host-surface 组）、`init-rerun-convergence.test.mjs`（TRIO → HOST_SURFACE）、`plugin/test/quay-init.test.mjs`、`install-config-driven-e2e.test.mjs`（删 CONFIG_CLASS 项）、`plugin/test/codex-stage1-adapter.test.mjs`（quay.ts → vendored dist + 禁 approval）、`plugin/test/codex-stage1-spawn-verify.test.mjs`（禁绝对 cwd，允许相对）、`plugin/scripts/codex-stage1-selfcheck.sh`、`codex-stage1-spawn-verify.sh`、`plugin/test/host-doctor.test.mjs`；文档：`plugin/skills/init/SKILL.md`（九项闭集 + `--agents-skills` + 三宿主安装）、`AGENTS.md`、`plugin/.codex/AGENTS.md`。

测试：`init.test.mjs` 102/102；`init-rerun-convergence` + `init-install-steps-user-scope` 12/12；`plugin/test/quay-init.test.mjs` 18/18；`codex-stage1-adapter` + `codex-stage1-spawn-verify` 39/39；`host-doctor.test.mjs` 10/10；`quay-init-laydown-closure.test.mjs` 7/7；`install-config-driven-e2e.test.mjs` 7/7；`scripts/agents-claude-drift-check.ts` exit 0；`npx tsc --noEmit -p packages/quay` exit 0。

### AC5 — --agents-skills 默认不写、显式才写

`init.test.mjs` 实测两臂：默认 `.agents/skills/` 为空目录（`readdirSync ⇒ []`）；`init --agents-skills --plugin-root <wt>/plugin` 后每个条目都是 `lstatSync().isSymbolicLink()` 且解析到真实 skill 目录（含 `quay-task-operator`）。CLOSED_SET 仍保留 `.agents/skills`（allowed write），默认不产生内容。

### 2026-12-07 第二轮：上一轮 fan-in 两条 suite 红的处理（逐条）

上一轮 `exited-not-landed` 的 rerun 点名两条：

1. **`plugin/test/agy-stage1-adapter.test.mjs` A4（确定性红，已修）** —— 本任务按 AC2 在 Core 的 `printInstallSteps` 打印 agy 安装说明；A4 当时用 `codeOnlyText`（只屏蔽注释、**保留字符串字面量**）做裸 `\b(agy|antigravity)\b` 扫描，把用户可见的安装说明判成分支。这是判据在错误位置判定（硬规则 2/3b）：判据标题自己写的就是 **branch**。修法 = 抽一条共享判定原语 `checker-lib.ts#hostNameBranchLines`，只判两类**真分支**位置：(i) 代码位置（注释/字符串/模板/正则字面量屏蔽）的 agy 标识符/属性/导入名；(ii) 以字符串字面量形态对宿主名的分支 —— `=== \"agy\"`、`[\"agy\"]`、`from \"./agy…\"`、`import(\"./agy…\")`。负控制写进 `checker-lib.test.mjs`：4 种真分支形态命中、安装说明字符串 0 命中。读数：`node --test plugin/test/checker-lib.test.mjs plugin/test/agy-stage1-adapter.test.mjs` → 30/30 绿；`node plugin/scripts/host-parity-check.ts --json` → `core.noAgyBranch passed`（`0 agy/antigravity branch hits in Core (code positions + host-literal branch shapes)`）。
   **硬规则 5b 扫出的第三个载体（同一个修）**：`plugin/scripts/agy-stage1-selfcheck.sh` 里还留着**第二份**实现（`grep -rInE '\b(agy|antigravity)\b'` 只滤注释行、保留字符串）。它与 TS 谓词语义不同并已漂移 —— 自检因此在 E9 里把安装说明报成 `FAIL`，使「未认证 ⇒ exit 3」变成 exit 1。已删除该副本，自检改为只打印一条指针（`note Core host-agnosticism is judged in ONE place: …`），判定留在 `host-parity-check core.noAgyBranch` + A4 两处消费的同一谓词上。读数：`node --test plugin/test/agy-stage1-adapter.test.mjs plugin/test/host-parity-check.test.mjs plugin/test/checker-lib.test.mjs` → 48/48 绿。
2. **`plugin/test/driver-anchor-stop.test.mjs` DoD（竞态假红，已修）** —— 日志行 `previous anchor record — …` 在写自己的 alive 记录**之前**落盘（顺序承重），测试读到日志行后**立即**读记录 ⇒ 与写盘赛跑。改为 `waitFor(() => readExitFile(root).pid === secondChild.pid)` 后再断言，强度不变（记录若永不覆盖仍超时失败）。`node --test plugin/test/driver-anchor-stop.test.mjs` → 13/13 绿。

### 2026-12-07 第二轮复验读数（本轮重跑，均为直接读数）

- AC1 — fixture `init` exit 0；`find` 显示 `.agents/skills`（空）、`AGENTS.md`、无 `.codex/config.toml`；`host-doctor --workspace <fixture> --home <fresh> --host codex --json` ⇒ `codex.consumerProjectMcp = passed`、`codex.workspaceConfig = not-evaluated`（带具名原因）。
- AC2 — 直接调 `printInstallSteps({homeDir:<fresh>})`：`── 1. Claude Code` / `── 2. Codex` / `── 3. agy (Google Antigravity CLI)` 三节齐全；Codex 节有 `codex mcp list` 检测、agy 节有 `agy mcp list` 检测；两节均无 project/local scope 配方。
- AC3 — `.codex/config.toml`：`args=[\"plugin/vendor/quay/dist/quay.js\",\"mcp\"]`、`cwd=\".\"`、无 `default_tools_approval_mode`；`host-doctor --workspace <worktree> --host codex --json` ⇒ `codex.workspaceApproval passed`、`codex.devWorkspaceMcpSource passed`、`codex.devWorkspaceCwd passed`；唯一红仍是宿主安装读数 `codex.installedSkillsMatch`（11 vs 12，缺 `quay-recover-dispatch`）。
- AC4 — `quay-init-closure-assertion.ts --gate` ⇒ PASS（6 file(s)，9 closed-set items）；九个测试文件 195/195；`npx tsc --noEmit -p packages/quay` exit 0。
- AC5 — 默认 `.agents/skills` ⇒ 0 项；`--agents-skills` ⇒ 15 个条目全为符号链接且可解析（含 `quay-task-operator`）。
- 合并 develop 后：`anti-drift-touches-check --task … --worktree <wt> --merge-target develop` ⇒ `ANTI-DRIFT OK: 23 actual file(s), all within declared Touches (24 glob(s))`；`bash scripts/test.sh --for-task gap-quay-init-host-surface-user-space --allow-thin` ⇒ **exit 0，316/316 pass**（scoped gate 绿）。

## 暗轴记录（ADR-007）

- L_D import-graph-check: files=658 edges=1897 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 retiredShimHits=0（exit 0 PASS）
- L_G archguard-runner: entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true（6 scopes，exit 0「PASS — no dependency cycles in any scope」）

## Touches

- tasks/gap-quay-init-host-surface-user-space.md
- packages/quay/src/init.ts
- packages/quay/src/init/delivery-surface.ts
- packages/quay/src/cli/init.ts
- plugin/scripts/quay-init-closure-assertion.ts
- plugin/scripts/host-doctor.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/checker-lib.ts
- plugin/scripts/codex-stage1-selfcheck.sh
- plugin/scripts/codex-stage1-spawn-verify.sh
- plugin/scripts/agy-stage1-selfcheck.sh
- packages/quay/test/init.test.mjs
- packages/quay/test/init-rerun-convergence.test.mjs
- packages/quay/test/install-config-driven-e2e.test.mjs
- plugin/test/quay-init.test.mjs
- plugin/test/host-doctor.test.mjs
- plugin/test/codex-stage1-adapter.test.mjs
- plugin/test/codex-stage1-spawn-verify.test.mjs
- plugin/test/agy-stage1-adapter.test.mjs
- plugin/test/driver-anchor-stop.test.mjs
- plugin/test/checker-lib.test.mjs
- .codex/config.toml
- AGENTS.md
- plugin/.codex/AGENTS.md
- plugin/skills/init/SKILL.md

## Blocker

**2026-12-07T11:00:54.381Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 新 anchor 覆盖 alive 记录（⛔ 不是删掉证据后什么都不写）
- run_id：wk-prod-anchor
- session_id：bb959b09-fd76-4ed4-b905-1bf369ed1bdb

（该两条 suite 红已由第二轮 worker 在 same session 内处理，见上方 Evidence「2026-12-07 第二轮」。）
