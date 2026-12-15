---
id: gap-codebuddy-skill-delivery-measurement
title: 隔离 HOME 实测 CodeBuddy 技能投递 M1–M6 并产出 Phase 1 evidence
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

按人 2026-12-15 裁定，为 CodeBuddy 授予执行面技能（全 12 个，含 `execute` / `loop-driver` / `drivers`），采用选项 C（package + marketplace + dev 通道开关）。本任务是门禁第一相：**在任何 `plugin/hosts.json` 编辑之前**，先在隔离 `HOME` / `CODEBUDDY_CONFIG_DIR` 里实测技能投递的 M1–M6 六个维度，产出版本化证据 `docs/evidence/codebuddy-skill-delivery-measurement.json`。

现状依据：`docs/evidence/codebuddy-phase0-measurement.json` 只测了 MCP 路径（`compatibility: passed`、`mcpPath: passed`），技能发现/投递从未被探测——它甚至不在该文件的 `notEvaluated` 数组里，因为 Phase 0 没有把技能当作待测维度。本机 CodeBuddy 2.191.2 的只读表面已证实机制存在：`codebuddy plugin install|validate|list|marketplace`、`.codebuddy-plugin/plugin.json` 的 `"skills": ["./skills/<name>"]`（实测 `cloudbase` 插件）、`~/.codebuddy/skills` 扫描目录、`SKILL.md` + YAML frontmatter。但“机制存在”不等于“投递成功”，本任务只产出读数，不编辑任何 host 声明。

<!-- dedup-ref --> 与 `gap-codebuddy-mcp-only-host-onboarding`（done）不重复：该任务交付 MCP-only 声明并断言技能缺失，本任务测量相反方向。与 `gap-codebuddy-mcp-phase0-probe` 不重复：该 probe 只测 MCP 路径。与 `gap-host-skill-mapping-three-hosts` 不重复：该任务编辑三宿主映射文案，本任务不编辑任何 `SKILL.md`。

## Contract

measure codebuddy_skill_delivery_arms = M1 清单校验 / M2 安装产物 / M3 会话内发现 / M4 描述预算 / M5 同名冲突 / M6 MCP 共存六条臂中以真实读数判为 passed 的条数（0/6 → 6/6）
band codebuddy_skill_delivery_arms = 6
invariant not_measured_is_not_delivered = 每条臂三值（passed / failed / not-evaluated）；not-evaluated 不得与 passed 同形，`--assert-measured` 下任一臂 not-evaluated ⇒ 非零退出；用户真实 `~/.codebuddy` 与 `~/.codebuddy/plugins` 在整轮前后 sha256/size/mtime 一致
invoke `node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json --assert-measured --evidence docs/evidence/codebuddy-skill-delivery-measurement.json`
control 删除 staged package 的 `skills/execute` ⇒ M2（12/12 安装产物）变红；把隔离 `HOME` 换成真实 `$HOME` ⇒ 用户配置零改动臂变红
resume n/a：纯测量与文件产出，无长跑作业或外部资源；证据文件本身即恢复入口

## AC

- [ ] AC1 **M1 清单校验（离线）**：在临时目录构建最小 CodeBuddy package（`.codebuddy-plugin/plugin.json` 的 `skills` 为显式路径数组 + 12 个 `skills/<name>/SKILL.md` + 根 `.mcp.json`），`codebuddy plugin validate <package>` 必须 exit 0 且 `valid:true`；再删掉数组里的一个项重跑，记录它是否仍 exit 0（证明 validate 不校验目录存在）。两次原始 stdout/exit 贴 §Verification。
- [ ] AC2 **M2 安装产物（隔离 HOME）**：用 `plugin/scripts/codebuddy-probe-lib.ts` 的 `makeIsolation()` 隔离 `HOME` / `CODEBUDDY_CONFIG_DIR` / 工作区，`codebuddy plugin install -s user <package>` 后在隔离根回读安装树，逐路径列出 12 个 `SKILL.md`（计数 12/12）；同一命令第二次运行安装树 sha256 不变（幂等）。
- [ ] AC3 **M3 会话内发现（唯一直接读数）**：在隔离根里用受控 `codebuddy -p` 回程读取技能列表，断言 12 个名字全部出现；该臂无法执行（无可用模型端点/未认证）时记 `not-evaluated` 并带命名理由，不得记 passed。⛔ `plugin validate` 通过或安装树存在都不能替代这条读数。
- [ ] AC4 **M4 描述预算**：记录 12 条技能描述在 CodeBuddy 列表中的实际字符数与截断标记（`truncateSkillsByCharBudget` / `skillCharBudget` 的读数），并区分“列表描述被截断”与“正文按需 Read 未被截断”；正文若存在硬顶（类似 agy 的 24000 字节）必须记录实测值，未观测到则记 `not-evaluated` 并写明探测方式。
- [ ] AC5 **M5 同名冲突**：在同时启用两个官方 marketplace（`cb_teams_marketplace`、`codebuddy-plugins-official`）的隔离环境里安装 quay 包，回读技能列表，断言每个 quay 技能名只出现一次；再启用第二个携带同名技能的通道 ⇒ 读数必须可辨地变为 ambiguous/red，不得静默取其一。
- [ ] AC6 **M6 MCP 共存**：安装技能包前后各跑一次 `codebuddy mcp list`，断言 `quay` 行仍为 `✓ Connected`；预置一个非本工具创建的 MCP entry（`foreign-entry`），安装后该 entry 逐字保留（字节相同）。
- [ ] AC7 **零副作用**：`/home/yale/.codebuddy` 下所有配置路径与 `~/.codebuddy/plugins` 的 sha256/size/mtime 在整轮测量前后一致；测量进程的 argv 逐条记录，模型可用判据用 `isModelCapableArgv` 而非字符串猜测。
- [ ] AC8 **证据文件**：probe 自身写出 `docs/evidence/codebuddy-skill-delivery-measurement.json`，含 `probe`、`generatedAt`、实测 `codebuddy.version`、六条臂的 `{state, detail, evidence}`、`notEvaluated[]`、`verdicts`；文件不得手编（与 Phase 0 的 `assertMeasured` 同款约束）。

## DoD

- [ ] AC1–AC8 全部通过，命令与原始输出逐字贴入本任务 §Verification；M3 若 not-evaluated 必须保留该状态与理由，不得写成“已投递”。
- [ ] `node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json --assert-measured` 在完整隔离环境里 exit 0；缺 CLI、缺模型端点两个负向运行各 exit 3 且带命名 `CAUSE=`。
- [ ] `node --test --test-reporter=tap plugin/test/codebuddy-skill-delivery-probe.test.mjs` 打印 `# fail 0`（假 CLI 夹具覆盖六臂与两个负向）。
- [ ] `bash scripts/test.sh --for-task gap-codebuddy-skill-delivery-measurement --allow-thin` 绿；`npx tsc --noEmit -p tsconfig.json` 绿。
- [ ] 新脚本已在 `plugin/scripts/capability-catalog-declarations.json` 声明目录六字段（QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER），`bash plugin/scripts/capability-catalog.sh` 自报条目数包含它们。

## Touches

- `tasks/gap-codebuddy-skill-delivery-measurement.md`
- `docs/evidence/codebuddy-skill-delivery-measurement.json` (new)
- `plugin/scripts/codebuddy-skill-delivery-probe.ts` (new)
- `plugin/scripts/codebuddy-skill-delivery-probe.sh` (new)
- `plugin/scripts/codebuddy-probe-lib.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/codebuddy-skill-delivery-probe.test.mjs` (new)

## Blocker

**2026-12-15T15:20:22.135Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 109 sites > baseline 108 — fix the new one (process.exitCode), do NOT raise the baseline: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：2dac7b11-1ab5-47a7-9351-c0a2570cb49f
