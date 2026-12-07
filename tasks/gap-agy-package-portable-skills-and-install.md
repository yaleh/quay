---
id: gap-agy-package-portable-skills-and-install
title: agy 包携带 12 个可移植技能 + 可重复安装/验证入口
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-execute-skill-24kb-compression
  - gap-init-skill-24kb-compression
  - gap-host-skills-single-source
---
## Proposal

agy 的 plugin/agy/skills/ 只交付 quay-task-operator 1 个技能；agy plugin list 在本机为空；消费项目 .agents/skills 全空。因此 agy 在其它项目实际只有 MCP、没有 quay 技能。宿主包需要携带与 Codex 同一组 12 个可移植技能，并有一个可重复的安装/验证入口。

## Plan

1. plugin/agy/skills/ 交付 12 个可移植技能（优先符号链接；若 agy plugin install 拒绝逃逸链接，安装器先 dereference 到 staging）。
2. plugin/agy/plugin.json 与 mcp_config.json 保持 strict JSON；agy plugin validate --strict 通过。
3. 新增 plugin/scripts/agy-plugin-install.sh：validate -> staging dereference -> agy plugin install -> 幂等 agy mcp add（先读 agy mcp list）-> 打印读数；支持 --dry-run / --verify。
4. plugin/scripts/publish-dist-branch.sh 增加 --install-agy，从 release artifact 安装，不装 dev。
5. agy-stage1-selfcheck.sh 与 agy-compat-probe.ts 改为遍历 hosts.json 的可移植集，不再硬编码单一技能。

## AC

- [x] agy plugin validate --strict --json plugin/agy exit 0，skills=12、mcpServers=1。
- [x] host-parity-check 的 agy.skillsDelivered 12/12 绿。
- [x] agy-plugin-install.sh --dry-run 列出 12 技能与 MCP 注册步骤且不写盘；--verify 对缺包/缺技能非零。
- [x] release artifact 含 plugin/agy 与 plugin/hosts.json（构建产物断言）。
- [x] agy selfcheck 在真实安装后报告 12 技能与 MCP 连接；缺失/未认证仍报 not-evaluated。

## DoD

agy 包携带 12 个可移植技能并通过 strict validate；安装器可在 release artifact 上重复执行并验证；host-parity-check 与 selfcheck 均绿。

## Evidence (2026-12-07, agy 1.5.25)

- AC1 — `agy plugin validate --strict --json plugin/agy` → exit 0，`components.skills=12`、`components.mcpServers=1`（唯一 finding 是 note: no logo）。测试 E3 在装有 agy 的机器上重跑同一读数；在没有 agy 的机器上 E3 显式 skip（不是 pass）。
- AC2 — `node --experimental-strip-types plugin/scripts/host-parity-check.ts` → `agy.skillsDelivered: 12/12 skills in plugin/agy/skills/`（PASS；测试 E2 钉住计数）。同一报告的 `skills.hostMappingCoversAllHosts` 仍红，属兄弟任务 gap-host-skill-mapping-three-hosts，不在本任务范围。
- AC3 — 真机读数：`bash plugin/scripts/agy-plugin-install.sh --dry-run` → exit 0，列出 12 个声明技能 + 5 步计划 + “NONE in --dry-run”，且临时 HOME 下无任何写入（测试 E4 断言 plugins/ 与 mcp_config.json 都不存在、并且 agy 的 argv 里没有 `install`）；`--verify`（未安装）→ exit 1 `installed package absent`（E5）；`--verify`（已装但缺一个声明技能）→ exit 1 并点名该技能（E6）。真机 install → `=== RESULT: PASS (12/12 declared skills installed, MCP server registered) ===`。
- AC4 — 用真实发布器组装产物：`bash plugin/scripts/publish-dist-branch.sh --no-build --branch agy-artifact-probe-3214785` → exit 0；对 orphan commit `git ls-tree -r` 实测：`agy/plugin.json`、`agy/mcp_config.json`、12 条 `agy/skills/*` 符号链接（120000，均指向 `../../skills/<name>`）、`hosts.json`（agy 相关 14 个条目 + hosts.json）；artifact 自带 `skills/init/SKILL.md`，链接在产物内可解析。发布器现在在 rsync 同一条断言链上强制 `[ -s ${WORK}/agy/plugin.json ] && [ -s ${WORK}/hosts.json ]`，缺任一即 ABORT（测试 E8 用 shipped-set 规则 + code-position 读法双钉）。端到端：`publish-dist-branch.sh --no-build --install-agy`（HOME 指到临时目录，未碰本机）→ 安装器直接以 `<artifact>/agy` 为 package、`<artifact>/hosts.json` 为声明 → `=== RESULT: PASS (12/12 declared skills installed, MCP server registered) ===`，exit 0，临时 HOME 下 `agy plugin list` 为 `12 skills, 1 MCP server`。两次 probe 分支（agy-artifact-probe-3214785 / agy-artifact-install-3214785）跑完即删，未 push。
- AC5 — 真机 `bash plugin/scripts/agy-stage1-selfcheck.sh` → `=== RESULT: PASS (agy 1.5.25; 12/12 declared skills, MCP server connected) ===`；安装包 `agy plugin list` 显示 `Components: 12 skills, 1 MCP server`，nested cwd 会话从 user-level server 列出 29 tool(s)。缺失/不可评估侧：agy 缺失 → exit 3（测试 D3）；未认证 → `RESULT: NOT-EVALUATED`、exit 3、且不得报成 “left no tool schemas”（测试 E9）；`--no-install/--no-register` 的 skip 也走 exit 3（不再有‘绿但没读’的出口）。

### 测量发现（改动了任务立案时的三个假设）

- ⛔ `plugin/agy/skills/quay-init` 不可行：agy 1.5.25 的 `plugin validate --strict` 对“文件夹名 ≠ SKILL.md frontmatter name”报 warning，而 strict 模式把 warning 当失败（实测 `name "init" doesn't match its folder "quay-init"`）。故 agy 包用**规范目录名** `init`，Codex 的 `packageName` 改名只属 Codex（其 builder 会改写 frontmatter）；host-parity-check 的 agy 分支随之读 `name`（其测试 fixture 同步）。这是对 Touches 里 `plugin/agy/skills/quay-init` 一项的替代，也是新增 `plugin/scripts/host-parity-check.ts` / `plugin/test/host-parity-check.test.mjs` 两项的原因。
- `plugin/agy/mcp_config.json` 无需改动（本就是 strict JSON 且形状正确）；仍保留在 Touches 作为断言对象。
- ⛔ `--uninstall` 不能顺带删 user-level MCP 注册：实测本机 2026-12-07，一次 `--uninstall`（含 `agy mcp remove`）把一个【插件安装之前就存在】的 quay 注册删掉了（`agy mcp list` 从 1 行变 0 行）。拆除不得删除自己没有创建的状态 ⇒ 默认只卸插件，`--unregister` 才是显式删除开关（测试 E10 双向钉住：不带 flag 时 argv 里没有 `remove`，带上时有）。事后已把该注册恢复原样。

该轴仍暗,理由:本改动只新增 bash 安装入口与 plugin/agy/skills 的符号链接，没有新增包依赖边或模块图结构，L_D/L_G 读数不随它变化。

## Touches

- tasks/gap-agy-package-portable-skills-and-install.md
- plugin/agy/plugin.json
- plugin/agy/mcp_config.json
- plugin/agy/skills/init (new)
- plugin/agy/skills/quay-file-task (new)
- plugin/agy/skills/quay-directive (new)
- plugin/agy/skills/quay-task-operator
- plugin/agy/skills/execute (new)
- plugin/agy/skills/loop-driver (new)
- plugin/agy/skills/drivers (new)
- plugin/agy/skills/quay-recover-dispatch (new)
- plugin/agy/skills/extension-point-refactor (new)
- plugin/agy/skills/quay-task-to-plan (new)
- plugin/agy/skills/quay-native-methodology (new)
- plugin/agy/skills/quay-webui-bootstrap-methodology (new)
- plugin/scripts/agy-plugin-install.sh (new)
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/publish-dist-branch.sh
- plugin/scripts/host-parity-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/hosts.json
- plugin/sh-census-baseline.json
- plugin/test/agy-stage1-adapter.test.mjs
- plugin/test/host-parity-check.test.mjs
