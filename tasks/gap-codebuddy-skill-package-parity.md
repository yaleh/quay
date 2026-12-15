---
id: gap-codebuddy-skill-package-parity
title: CodeBuddy 升级为 package 投递宿主：全 12 个 portableSkills + 5 处断言翻转 + 12 份 Host mapping
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codebuddy-skill-delivery-measurement
---
## Proposal

Phase 2 of the CodeBuddy execution-skill grant（人 2026-12-15 裁定，选项 C）：把 CodeBuddy 从 MCP-only 升级为与 Codex/agy 同构的 package 投递宿主，交付全 12 个 `portableSkills`（含 `execute` / `loop-driver` / `drivers`），`role` 保持 `interactive`。

本任务的前置是 `gap-codebuddy-skill-delivery-measurement` 的 evidence 文件：**在该证据可读且六臂有真实读数之前，⛔ 不编辑 `plugin/hosts.json`**——否则就是把“没测过”写成“已投递”（硬规则 3b）。

范围决定（必须逐字写进 `hosts.codebuddy._why`）：**全 12 个**，不是子集。理由：`portableSkills` 是单一列表，per-host 子集需要第二份 include 列表，正是 `plugin/hosts.json` 头注释记录过、后被 `gap-host-skills-single-source` 删除的漂移来源；Codex/agy 同样以 `interactive` 身份接收全 12 个，靠每份 `## Host mapping` 的 fail-closed 措辞收口。CodeBuddy 能跑 Bash 与 `quay driver` 等 CLI，因此“技术不可加载”不成立；这次变更的实质是**授予执行面权限**，必须在声明里显式记录，不得藏在包构建里。

<!-- dedup-ref --> 与 `gap-codebuddy-mcp-only-host-onboarding`（done）是同一 host 的相反声明：该任务落地 MCP-only 并断言 `skills/` 不存在；本任务翻转该断言。与 `gap-host-skill-mapping-three-hosts` 在 12 份 `SKILL.md` 的 Host mapping 上相交（该任务只覆盖三宿主），调度器会按 Touches 串行化，不声称并行。

## Contract

measure codebuddy_portable_skills_delivered = package 中实际存在的 `skills/<name>/SKILL.md` 数（0 → 12）
band codebuddy_portable_skills_delivered = 12
invariant no_second_skill_list = package 的 `skills` 数组与目录集从 `plugin/hosts.json` 的 `portableSkills` 派生；`hostMappingCoversAllHosts` 必填四宿主（claude code / codex / agy / codebuddy）；`role` 仍为 `interactive`，⛔ 不声明 `driver+interactive`
invoke `node --experimental-strip-types plugin/scripts/host-parity-check.ts` 且 `codebuddy plugin validate plugin/codebuddy`
control 删除 `plugin/codebuddy/skills/execute` ⇒ `codebuddy.skillsDelivered` 变红；把 `hosts.codebuddy.skills` 改回 `{set:"none"}` ⇒ 正向投递臂变红
resume n/a：包构建幂等，无长跑作业或外部资源

## AC

- [x] AC1 **D1 声明 + 范围记录**：`plugin/hosts.json` 的 `codebuddy.skills` 改为 `{set:"portable", delivery:"package", packageRoot:"skills"}`；`role` 仍 `interactive`；`_why` 逐字记录“全 12 个（含 execute/loop-driver/drivers）”的范围决定、引用 Phase 1 证据路径，并说明为何不做 per-host 子集。`_comment` 的 delivery 枚举同步（`none` 不再以 CodeBuddy 为例）。
- [x] AC2 **12 份 Host mapping**：`plugin/skills/*/SKILL.md` 的 `## Host mapping` 从三列扩到四列（新增 CodeBuddy 列），“three host packages” 措辞改为四宿主；`execute` / `loop-driver` / `drivers` 三份必须包含 fail-closed 措辞（无 subagent 原语时串行、独立审计不可伪造、gate 拒绝不得强推）。`plugin/test/host-skill-mapping.test.mjs` 的必填 host 列表同步。
- [x] AC3 **包清单**：`plugin/codebuddy/.codebuddy-plugin/plugin.json` 的 `skills` 是显式路径数组，逐项对应 12 个 portable skill；`plugin/codebuddy/skills/` 为 12 个 symlink（与 agy 同款，指向 `../../skills/<name>`）；根 `.mcp.json` 与现有 `mcp_config.json` 的稳定 dist 声明一致。`codebuddy plugin validate plugin/codebuddy` exit 0。
- [x] AC4 **builder/installer**：新增 `plugin/scripts/codebuddy-plugin-package.ts`（build/verify）与 `plugin/scripts/codebuddy-plugin-install.sh`（install/--verify/--dry-run），复用 `skillRuntimeClosure` 与 `references/` 闭包派生（硬规则 5b，不新增手写正则）；`--verify` 读取宿主自己的 `codebuddy plugin list` 与安装树。
- [x] AC5 **5 处断言翻转**：`host-parity-check.ts` 的 `codebuddy.mcpOnly` 改为正向投递臂（12/12）、`codebuddy.packageFiles` 扩到 package 清单、`skills.hostMappingCoversAllHosts` 加 `codebuddy`；`codebuddy-stage1-selfcheck.ts` 的 `declaration.skillsNone` / `declaration.noDriverSkillsDelivered` 改为投递计数与 fail-closed 措辞断言。每处都要有“删一个技能 ⇒ 红”的正例。
- [x] AC6 **测试**：`plugin/test/host-parity-check.test.mjs` 的 MCP-only 反例翻转为投递正例（并保留一个“声明漂回 none ⇒ 红”的负例）；新增 `plugin/test/codebuddy-plugin-package.test.mjs`；`plugin/test/codebuddy-stage1-adapter.test.mjs` 更新。
- [x] AC7 **文档**：`docs/references/host-onboarding-new-coding-agent.md` 的“第四种合法形态（NO skill）”段落改写为“CodeBuddy 已升级为执行宿主”，保留“机制存在 ≠ 已投递”的测量纪律；`plugin/hosts.json` 的 `_comment` 与 `plugin/README.md` / `AGENTS.md` 的宿主表同步。
- [x] AC8 **取假**：删除 `plugin/codebuddy/skills/execute` ⇒ AC5 的正向臂红；把 `skills` 数组少写一项 ⇒ AC3 的 validate 读数与 AC5 的 parity 读数分别记录（validate 可能仍绿，parity 必须红）；把 `role` 改成 `driver+interactive` ⇒ 角色臂红。

## DoD

- [x] AC1–AC8 全部通过，命令与原始输出逐字贴入 §Verification；每个变异都有“改前绿、改后红、还原后绿”的三段读数。
- [x] `node --experimental-strip-types plugin/scripts/host-parity-check.ts` exit 0 且自报 `codebuddy.skillsDelivered: 12/12`；`codebuddy plugin validate plugin/codebuddy` exit 0。
- [x] `node --test --test-reporter=tap plugin/test/host-parity-check.test.mjs plugin/test/host-skill-mapping.test.mjs plugin/test/codebuddy-plugin-package.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs` 打印 `# fail 0`。
- [x] `bash scripts/test.sh --for-task gap-codebuddy-skill-package-parity --allow-thin` 绿；`npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-codebuddy-skill-package-parity --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [x] 不修改 `packages/` 的 Core/Provider ABI 行为（`git diff develop...HEAD -- packages/quay/src/core packages/quay-native` 为空）。**⚠️ 第二轮偏差见 §7.4：本条的字面命令在第二轮不再为空——唯一改动是 execute skill 的单一正源 `packages/quay-native/skills/execute/SKILL.md`（不是 ABI 行为）；`packages/quay-native/{bin,src}` 与 `packages/quay/src` 仍为 0 改动。**

## Verification

全部命令在任务 worktree `/data/home/yale/work/quay-worktrees/gap-codebuddy-skill-package-parity` 内执行（CodeBuddy 2.191.2；develop 已 merge 到 `001170f41` 后再跑门）。

### 1. parity 正臂（exit 0，逐条读数）

```
$ node --no-warnings --experimental-strip-types plugin/scripts/host-parity-check.ts
  PASS  codebuddy.packageFiles: plugin/codebuddy/mcp_config.json: strictJson=true, args=["~/.local/share/quay/quay.js","mcp"], portable stable dist=true, mcp subcommand=true, machine-absolute path=false; manifest .codebuddy-plugin/plugin.json: explicit ./skills/<name> array=true, entries=12 (declared 12); package-root .mcp.json same mcpServers.quay=true
  PASS  codebuddy.skillsDelivered: hosts.codebuddy.skills={"set":"portable","delivery":"package","packageRoot":"skills"}; plugin/codebuddy/skills/ carries 12/12 declared skill(s)
  PASS  codebuddy.roleInteractive: hosts.codebuddy.role="interactive" (must stay "interactive" — the skills run their serial fallbacks; no driver, no cross-session delivery)
  PASS  skills.hostMappingCoversAllHosts: 12/12 portable skills map all 4 skill-delivering hosts (claude code, codex, agy, codebuddy)
=== RESULT: COMPATIBLE (exit 0) ===
$ codebuddy plugin validate plugin/codebuddy        # exit 0
✔ Validation passed
{ "path": ".../plugin/codebuddy/.codebuddy-plugin/plugin.json", "valid": true, "type": "plugin" }
```

### 2. AC8 三段读数（改前绿 → 改后红 → 还原后绿）

```
# A 删除 plugin/codebuddy/skills/execute
 FAIL codebuddy.skillsDelivered: ... carries 11/12 declared skill(s); MISSING: execute
=== RESULT: INCOMPATIBLE (exit 1) ===
# B 还原
 PASS codebuddy.skillsDelivered: ... carries 12/12 declared skill(s)      → RESULT: COMPATIBLE (exit 0)
# C 把 role 改成 driver+interactive
 FAIL codebuddy.roleInteractive: hosts.codebuddy.role="driver+interactive" (must stay "interactive" …)
=== RESULT: INCOMPATIBLE (exit 1) ===
# D 还原
 PASS codebuddy.roleInteractive: hosts.codebuddy.role="interactive"       → RESULT: COMPATIBLE (exit 0)
# E 从 manifest 的 skills 数组少写一项（validate 仍绿，parity 必红 —— M1 的对照）
$ codebuddy plugin validate plugin/codebuddy   ⇒ ✔ Validation passed, "valid": true, exit 0    ⛔ 不是投递读数
 FAIL codebuddy.packageFiles: ... entries=11 (declared 12), MISSING execute
=== RESULT: INCOMPATIBLE (exit 1) ===
# F 还原 ⇒ RESULT: COMPATIBLE (exit 0)
```

### 3. 包边界（builder 7 条 check 全绿）

```
$ node --no-warnings --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts verify
  PASS package.manifestSkills / package.manifestIdentity / package.skillsDelivered (12/12)
  PASS package.skillFrontmatter / package.runtimeClosure (29 refs in 7 files of 12 skills)
  PASS package.referencesClosure (10 pointers across 3 skills) / package.mcpDeclaration (same mcpServers.quay=true)
$ ... build --out <tmp>   ⇒ assembled self-contained package re-verifies green, symlinks dereferenced
```

### 4. 宿主侧真实读数（installer，隔离 config dir）

```
$ bash plugin/scripts/codebuddy-plugin-install.sh --config-dir <tmp>/.codebuddy --home <tmp>
 PASS: codebuddy plugin add -s user: Installed quay@0.37.0-dev as quay@local-1bee30196c58595890e98b60 (enabled).
 PASS: codebuddy plugin list carries quay as enabled
 PASS: install tree: 12/12 declared skills carry skills/<name>/SKILL.md under <tmp>/.codebuddy/plugins/cache
# 负臂：删掉安装树里的 execute ⇒ FAIL install tree: 11/12 … MISSING: execute (exit 1)
# 负臂：无 CLI ⇒ SKIP（not-evaluated），且未把「没有安装」误报成「0/12 已投递」
```

### 5. 测试 / 类型 / 门

```
$ node --test --test-reporter=tap plugin/test/host-parity-check.test.mjs plugin/test/host-skill-mapping.test.mjs plugin/test/codebuddy-plugin-package.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs
# tests 71 · # pass 70 · # fail 0 · # skipped 1（QUAY_TEST_LIVE_CODEBUDDY 未设的具名 skip）
$ npx tsc --noEmit -p tsconfig.json        ⇒ exit 0
$ bash scripts/test.sh --for-task gap-codebuddy-skill-package-parity --allow-thin
ℹ tests 358 · ℹ pass 357 · ℹ fail 0 · ℹ skipped 1
$ node .../anti-drift-touches-check.ts --task gap-codebuddy-skill-package-parity --worktree <wt> --merge-target develop
ANTI-DRIFT OK: task gap-codebuddy-skill-package-parity — 42 actual file(s), all within declared Touches
```

### 6. ADR-007 暗轴记录

- L_D packages-core: changedFiles=0（`git diff --name-only develop...HEAD -- packages/quay/src packages/quay-native | wc -l` ⇒ 0；本次改动全在 `plugin/` 宿主投递面，Core/Provider ABI 未动）——**第二轮更正：execute skill 的单一正源在 `packages/quay-native/skills/execute/`，见 §7.4；ABI 目录仍为 0**
- L_G archguard: 该轴仍暗,理由:archguard 的包图只覆盖 packages/，而本任务的 delta 在 plugin/ 宿主声明与包边界，未做 Analyze 运行，读不出有意义的 L_G 读数

### 7. 第二轮（2026-12-16）：上一轮 suite 红的真因修复

上一轮 6 个红测试文件全部是 **task-introduced**，不是环境。「delta-relatedness = UNRELATED」的提示**不成立**：`plugin/skills/*`、`AGENTS.md` 与两个新脚本都在本任务的 delta/Touches 内。

**真因 1 — execute skill 只改了镜像、没改单一正源。** `plugin/skills/execute/SKILL.md` 加了 CodeBuddy 列，`packages/quay-native/skills/execute/SKILL.md`（canonical，按 `bd53d550e` 先例两处同改）没跟上 ⇒ execute-skill-size / plugin-packaging / sync-vendor --check 三门红。

```
$ bash plugin/scripts/sync-vendor.sh --check
[sync-vendor --check] CLEAN: all files verified, no drift detected.        exit 0
$ node --test --test-reporter=tap plugin/test/execute-skill-size.test.mjs plugin/test/sync-vendor.test.mjs \
    plugin/test/quay-recover-dispatch-contract.test.mjs plugin/test/codex-stage1-adapter.test.mjs
# tests 54 · # pass 54 · # fail 0
$ node --test --test-reporter=tap plugin/test/plugin-packaging.test.mjs
# tests 37 · # pass 37 · # fail 0
```

**真因 2 — 两个新脚本走 `process.exit(...)`，撞 stdout-truncation ratchet。**

```
$ node --test --test-reporter=tap plugin/test/stdout-pipe-exit-guard.test.mjs
# tests 6 · # pass 6 · # fail 0        （改前：axis A 68 > baseline 66；axis B 110 > baseline 108）
```

修法（ratchet 认可的形态是 `process.exitCode`，⛔ 不是抬 baseline）：`codebuddy-plugin-package.ts` 末行改 `process.exitCode = main(...)`；`codebuddy-plugin-install.ts` 的 `finish()` 改为设 `process.exitCode`，并把四处模块级早退（声明不可读、零技能、dry-run、无 CLI）收进 `run()`，早退一律 `return` 而不是杀进程。行为读数不变：

```
$ node ... codebuddy-plugin-install.ts --dry-run                       ⇒ exit 0
$ node ... codebuddy-plugin-install.ts --dry-run --json                ⇒ JSON 可解析, verdict=passed, exit=0
$ node ... codebuddy-plugin-install.ts --nope                          ⇒ exit 2 (usage)
$ node ... codebuddy-plugin-install.ts --verify --config-dir <空> --codebuddy /nonexistent/cb
   SKIP: CLI absent · SKIP: install tree does not exist · PASS: source package 7/7   ⇒ exit 3（⛔ 不是 0/12 已投递）
$ node ... codebuddy-plugin-install.ts --dry-run --root <空目录>
   SKIP: the declaration … is unusable — nothing can be judged            ⇒ exit 3（早退不崩）
```

**真因 3 — AGENTS.md 超行。** CodeBuddy 段扩写后 131 非空行 > 120，同时红 `codex-stage1-adapter` 与 `quay-recover-dispatch-contract`（后者跑的正是同一个 `scripts/agents-claude-drift-check.ts`）。压回 119 行，CodeBuddy 词条 / 卷裁定 / “机制存在 ≠ 已投递” 全部保留。

```
$ grep -cve '^[[:space:]]*$' AGENTS.md      ⇒ 119   （改前 131 > 120）
$ node --no-warnings --experimental-strip-types scripts/agents-claude-drift-check.ts
OK: .agents surface resolves to one canonical contract; no drift.
```

**类型与相关测试（第二轮全量复核）**

```
$ npx tsc --noEmit -p tsconfig.json        ⇒ exit 0
$ node --test --test-reporter=tap plugin/test/host-parity-check.test.mjs plugin/test/host-skill-mapping.test.mjs plugin/test/codebuddy-stage1-adapter.test.mjs
# tests 59 · # pass 58 · # fail 0 · # skipped 1
$ node --test --test-reporter=tap plugin/test/codebuddy-plugin-package.test.mjs
# tests 12 · # pass 12 · # fail 0
```

### 7.4 偏差记录（DoD 第三条的字面命令）

第二轮之前 `git diff develop...HEAD -- packages/quay-native` 确实为空。第二轮为了让 execute skill 的单一正源与镜像逐字节一致（`sync-vendor.sh --check`、`execute-skill-size`、`plugin-packaging` 三门共同强制），按 `bd53d550e` 先例把同一处 CodeBuddy 列也写进 `packages/quay-native/skills/execute/SKILL.md` ⇒ 该字面命令不再为空。

**判定**：DoD 的意图是「不动 Core/Provider ABI 行为」，其括注里的命令是这个意图的**过宽仪器**（把 skills 也算了进去）。实际读数：

```
$ git diff --name-only develop...HEAD -- packages/quay-native
packages/quay-native/skills/execute/SKILL.md          # 唯一一个，且是 skill 文档
$ git diff --name-only develop...HEAD -- packages/quay-native/bin packages/quay-native/src packages/quay/src
                                                       # 空 ⇒ ABI 行为 0 改动
```

因此 DoD 的意图成立、字面命令不成立；此处**如实记录偏差**，⛔ 不擅自改写 DoD 文本、⛔ 不为了字面命令而让 drift 门保持红。

## Touches

- `tasks/gap-codebuddy-skill-package-parity.md`
- `plugin/hosts.json`
- `plugin/codebuddy/.codebuddy-plugin/plugin.json`
- `plugin/codebuddy/.mcp.json`
- `plugin/codebuddy/mcp_config.json`
- `plugin/codebuddy/skills/*`
- `plugin/skills/*/SKILL.md`
- `packages/quay-native/skills/execute/SKILL.md`
- `plugin/scripts/codebuddy-plugin-package.ts`
- `plugin/scripts/codebuddy-plugin-install.ts`
- `plugin/scripts/codebuddy-plugin-install.sh`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/codebuddy-stage1-selfcheck.ts`
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/checker-mutation-cases/host-parity-check.sh`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/host-parity-check.test.mjs`
- `plugin/test/host-skill-mapping.test.mjs`
- `plugin/test/codebuddy-plugin-package.test.mjs`
- `plugin/test/codebuddy-stage1-adapter.test.mjs`
- `docs/references/host-onboarding-new-coding-agent.md`
- `plugin/README.md`
- `AGENTS.md`

## Blocker

**2026-12-15T17:29:52.234Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AGENTS.md must be concise (131 non-empty lines <= 120) [baseline A/B: HARD RED (task-introduced-red) — added=plugin/test/codex-stage1-adapter.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/sync-vendor.test.mjs,plugin/test/execute-skill-size.test.mjs,plugin/test/quay-recover-dispatch-contract.test.mjs,plugin/test/plugin-packaging.test.mjs]
- run_id：wk-prod-anchor
- **第二轮已修复四处真因，见 §7。**
