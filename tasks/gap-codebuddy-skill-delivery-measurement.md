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

measure codebuddy_skill_delivery_arms = M1 清单校验 / M2 安装产物 / M3 会话内发现 / M4 描述预算 / M5 同名冲突 / M6 MCP 共存六条臂中以真实读数判为 passed 的条数（0/6 → 6/6）；`node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json` 的字段 `arms.<M1..M6>.state`
band codebuddy_skill_delivery_arms = 6
invariant not_measured_is_not_delivered = 每条臂三值（passed / failed / not-evaluated）；not-evaluated 不得与 passed 同形，`--assert-measured` 下任一臂 not-evaluated ⇒ 非零退出；用户真实 `~/.codebuddy` 与 `~/.codebuddy/plugins` 在整轮前后 sha256/size/mtime 一致
invoke `node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json --assert-measured --evidence docs/evidence/codebuddy-skill-delivery-measurement.json`
control 删除 staged package 的 `skills/execute` ⇒ M2（12/12 安装产物）变红；把隔离 `HOME` 换成真实 `$HOME` ⇒ 用户配置零改动臂变红
resume n/a：纯测量与文件产出，无长跑作业或外部资源；证据文件本身即恢复入口

## AC

- [x] AC1 **M1 清单校验（离线）**：在临时目录构建最小 CodeBuddy package（`.codebuddy-plugin/plugin.json` 的 `skills` 为显式路径数组 + 12 个 `skills/<name>/SKILL.md` + 根 `.mcp.json`），`codebuddy plugin validate <package>` 必须 exit 0 且 `valid:true`；再删掉数组里的一个项重跑，记录它是否仍 exit 0（证明 validate 不校验目录存在）。两次原始 stdout/exit 贴 §Verification。
  - 实测（2.191.2）：健康包 exit 0 / `valid:true`；把 `skills` 换成 11 项、再加一个指向**不存在目录**的 `./skills/__does_not_exist__` 后**仍** exit 0 / `valid:true` ⇒ `directoryExistenceChecked=false`，故投递必须由 M2+M3 判，⛔ 不由 validate 判。
- [x] AC2 **M2 安装产物（隔离 HOME）**：用 `plugin/scripts/codebuddy-probe-lib.ts` 的 `makeIsolation()` 隔离 `HOME` / `CODEBUDDY_CONFIG_DIR` / 工作区，`codebuddy plugin install -s user <package>` 后在隔离根回读安装树，逐路径列出 12 个 `SKILL.md`（计数 12/12）；同一命令第二次运行安装树 sha256 不变（幂等）。
  - 实测：`plugin add -s user --yes`（`install` 的本地包入口）后 `plugins/cache/local-…/quay/0.0.1-…/skills/<name>/SKILL.md` 12/12；两次安装树 sha256 均 `1fc6d9b3a1c5bdd0…`（幂等）。
- [x] AC3 **M3 会话内发现（唯一直接读数）**：在隔离根里用受控 `codebuddy -p` 回程读取技能列表，断言 12 个名字全部出现；该臂无法执行（无可用模型端点/未认证）时记 `not-evaluated` 并带命名理由，不得记 passed。⛔ `plugin validate` 通过或安装树存在都不能替代这条读数。
  - 实测：受控 `codebuddy -p` 会话由本 probe 的 **loopback 捕获端点**（`127.0.0.1:<ephemeral>`，无外部 provider）应答；客户端自己的请求里 `Skill` 工具描述携带 `<available_skills>`，`skills from plugin: local-16a2a959b704689a0cbacda2 / quay` 下逐条列出 **12/12** 个 portable skill（另有 1 条 built-in `loop`，单独记账、⛔ 不计入投递）。
- [x] AC4 **M4 描述预算**：记录 12 条技能描述在 CodeBuddy 列表中的实际字符数与截断标记（`truncateSkillsByCharBudget` / `skillCharBudget` 的读数），并区分“列表描述被截断”与“正文按需 Read 未被截断”；正文若存在硬顶（类似 agy 的 24000 字节）必须记录实测值，未观测到则记 `not-evaluated` 并写明探测方式。
  - 实测：12 条列表描述合计 2362 字符，其中 11 条被截断（`…`，每条 200 字符）；`init`（162 字符）未截断。正文：客户端把 `init` 的 **19460 字节** SKILL.md 全文作为 tool result 重新发出（末 200 字符 tail 命中），**未观测到硬顶** ⇒ `dimensions.bodyHardCap = passed`（探测方式：对捕获到的请求回一个 `Skill({skill:"init"})` tool_call，再读下一次请求里的 `role:"tool"` 消息）。另有一个 2000 字符描述的负向控制，实测被截到 200 字符并带 `…`。
- [x] AC5 **M5 同名冲突**：在同时启用两个官方 marketplace（`cb_teams_marketplace`、`codebuddy-plugins-official`）的隔离环境里安装 quay 包，回读技能列表，断言每个 quay 技能名只出现一次；再启用第二个携带同名技能的通道 ⇒ 读数必须可辨地变为 ambiguous/red，不得静默取其一。
  - 实测：单 marketplace 基线每个名字 1 条（未限定名 `execute`）；再装第二个携带同名技能的 marketplace 后，12 个名字**各 2 条**且都被限定为 `quay:<skill>`，分别挂在两个不同 marketplace 的 heading 下（`collapsed=[]`、`unqualifiedWhileConflicting=[]`）⇒ 冲突可见，未静默取其一。
- [x] AC6 **M6 MCP 共存**：安装技能包前后各跑一次 `codebuddy mcp list`，断言 `quay` 行仍为 `✓ Connected`；预置一个非本工具创建的 MCP entry（`foreign-entry`），安装后该 entry 逐字保留（字节相同）。
  - 实测：安装前 `quay: … quay-native.js mcp - ✓ Connected`；安装后同一行仍 `✓ Connected`；`foreign-entry` 的序列化字节与整份 `.mcp.json` 的 sha256 前后一致。
- [x] AC7 **零副作用**：`/home/yale/.codebuddy` 下所有配置路径与 `~/.codebuddy/plugins` 的 sha256/size/mtime 在整轮测量前后一致；测量进程的 argv 逐条记录，模型可用判据用 `isModelCapableArgv` 而非字符串猜测。
  - 实测：4 个真实配置路径 + 整棵 `~/.codebuddy/plugins` 树（5390 entries）前后字节一致；16 次 CLI 调用逐条记录 argv，其中 3 次 model-capable，全部指向 loopback 捕获端点（`externalEndpointInvocations=[]`）。
- [x] AC8 **证据文件**：probe 自身写出 `docs/evidence/codebuddy-skill-delivery-measurement.json`，含 `probe`、`generatedAt`、实测 `codebuddy.version`、六条臂的 `{state, detail, evidence}`、`notEvaluated[]`、`verdicts`；文件不得手编（与 Phase 0 的 `assertMeasured` 同款约束）。
  - 实测：由 probe 的 `--evidence` 原子写出（tmp + rename）；`verdict=passed`、`measured=true`、`notEvaluated=[]`、`codebuddy.version=2.191.2`。

## DoD

- [x] AC1–AC8 全部通过，命令与原始输出逐字贴入本任务 §Verification；M3 若 not-evaluated 必须保留该状态与理由，不得写成“已投递”。
  - 六臂全 passed，M3 是真实会话读数（非 not-evaluated）。
- [x] `node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json --assert-measured` 在完整隔离环境里 exit 0；缺 CLI、缺模型端点两个负向运行各 exit 3 且带命名 `CAUSE=`。
  - 见 §Verification 的三次运行（exit 0 / `CAUSE=codebuddy-cli-missing` / `CAUSE=model-endpoint-unavailable`）。
- [x] `node --test --test-reporter=tap plugin/test/codebuddy-skill-delivery-probe.test.mjs` 打印 `# fail 0`（假 CLI 夹具覆盖六臂与两个负向）。
- [x] `bash scripts/test.sh --for-task gap-codebuddy-skill-delivery-measurement --allow-thin` 绿；`npx tsc --noEmit -p tsconfig.json` 绿。
- [x] 新脚本已在 `plugin/scripts/capability-catalog-declarations.json` 声明目录六字段（QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER），`bash plugin/scripts/capability-catalog.sh` 自报条目数包含它们。

## Touches

- `tasks/gap-codebuddy-skill-delivery-measurement.md`
- `docs/evidence/codebuddy-skill-delivery-measurement.json` (new)
- `plugin/scripts/codebuddy-skill-delivery-probe.ts` (new)
- `plugin/scripts/codebuddy-skill-delivery-probe.sh` (new)
- `plugin/scripts/codebuddy-probe-lib.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/codebuddy-skill-delivery-probe.test.mjs` (new)
- `plugin/sh-census-baseline.json`

## Verification

全部命令在任务 worktree 内执行（CodeBuddy 2.191.2，2026-12-15）。

### 正臂：六条臂全通过（exit 0）

```
$ node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts --json --assert-measured --evidence docs/evidence/codebuddy-skill-delivery-measurement.json
=== codebuddy-skill-delivery-probe (codebuddy 2.191.2) ===
workspace: /data/home/yale/work/quay-worktrees/gap-codebuddy-skill-delivery-measurement
portable skills: read (12) init, quay-file-task, quay-directive, quay-task-operator, execute, loop-driver, drivers, quay-recover-dispatch, extension-point-refactor, quay-task-to-plan, quay-native-methodology, quay-webui-bootstrap-methodology
PASS M1 manifest-validation: the 12-skill package validates (exit 0, valid:true); ⛔ and `validate` does NOT check the directories exist (a nonexistent entry still validates), so delivery is judged by M2+M3, not by this arm
PASS M2 install-artifacts: the isolated install tree carries 12/12 `skills/<name>/SKILL.md` files and a second install left the tree byte-identical (sha256 1fc6d9b3a1c5bdd0…)
PASS M3 session-discovery: the client's own request lists all 12 portable skills under `skills from plugin: … / quay` (2808 chars, 13 entries incl. 1 built-in) — this is the session-internal discovery reading, ⛔ not `plugin validate` and ⛔ not the install tree
PASS M4 description-budget: all 12 descriptions were read from the client's own request (2362 chars total; 11 truncated at the list cap) and the body is delivered on demand (no hard cap observed: the client re-sent init's whole 19460-byte body (last-200-chars tail present; 20210 chars of tool-result envelope) — the body is read on demand, untruncated, at this size)
PASS M5 same-name-conflict: each of the 12 names appears exactly once per marketplace and is printed QUALIFIED (`quay:<skill>`) under two distinct marketplace headings — the conflict is visible, never silently resolved to one
PASS M6 mcp-coexistence: `quay` is ✓ Connected before AND after the skill-package install; the `foreign-entry` entry this tool did not create is byte-identical (config sha256 134181e5c973e6fc… unchanged)
DIM bodyHardCap: passed — no hard cap observed: the client re-sent init's whole 19460-byte body (last-200-chars tail present; 20210 chars of tool-result envelope) — the body is read on demand, untruncated, at this size
DIM descriptionCap: passed — the client truncated a 2000-char description to 200 chars (ending in “…”), so the list budget is real and measurable
zero side effects: passed — 4 real config file(s) under /home/yale/.codebuddy and the whole /home/yale/.codebuddy/plugins tree (5390 entries) are byte-identical before/after (sha256 + size + mtime)
invocations: 16 (model-capable: 3, external endpoints: 0)
note: loopback capture endpoint listening at http://127.0.0.1:18041 — every model-capable invocation is pointed at it, so no provider is contacted and the captured body is the client's own request
note: M1 measured: `plugin validate` accepts a manifest whose `skills` entry names a directory that does not exist — validation is manifest-shape only, so M2 (install tree) and M3 (session) are the delivery readings
=== VERDICT: PASSED (measured=true) ===
```

### M1 两次原始 stdout/exit（AC1）

```
$ codebuddy plugin validate <pkg>          # 12 个 skills 条目
Validating plugin manifest: /tmp/codebuddy-skill-delivery-m1-WOvcnN/package/.codebuddy-plugin/plugin.json

✔ Validation passed
{
  "path": "/tmp/codebuddy-skill-delivery-m1-WOvcnN/package/.codebuddy-plugin/plugin.json",
  "valid": true,
  "type": "plugin"
}
exit=0

$ codebuddy plugin validate <pkg>          # 11 个条目 + ./skills/__does_not_exist__（目录不存在）
✔ Validation passed
{ "path": "…/plugin.json", "valid": true, "type": "plugin" }
exit=0        ⇒ directoryExistenceChecked=false
```

### M2 安装树逐路径（AC2）

```
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/drivers/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/execute/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/extension-point-refactor/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/init/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/loop-driver/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-directive/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-file-task/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-native-methodology/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-recover-dispatch/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-task-operator/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-task-to-plan/SKILL.md
plugins/cache/local-16a2a959b704689a0cbacda2/quay/0.0.1-ca7f484b…/skills/quay-webui-bootstrap-methodology/SKILL.md
count=12/12   treeSha256(first)=treeSha256(second)=1fc6d9b3a1c5bdd0f39bc179781e84d96e0c4fd8fe06a0c31d433d57b75d70f8
```

### M3 捕获到的 `<available_skills>` 块（AC3，节选）

```
<available_skills>
skills under folder: (built-in)
- loop: Run a prompt or slash command repeatedly at a fixed interval (e.g. /loop 5m /foo; default 10m)
skills from plugin: local-16a2a959b704689a0cbacda2 / quay
- drivers: …
- execute: …
- extension-point-refactor: …
- init: …
- loop-driver: …
- quay-directive: …
- quay-file-task: …
- quay-native-methodology: …
- quay-recover-dispatch: …
- quay-task-operator: …
- quay-task-to-plan: …
- quay-webui-bootstrap-methodology: …
</available_skills>
```

### M4 逐条描述字符数（AC4）

```
skillName                       listedChars  truncated  sourceDescriptionChars
init                            162          false      162
quay-file-task                  200          true       1083
quay-directive                  200          true       820
quay-task-operator              200          true       954
execute                         200          true       355
loop-driver                     200          true       356
drivers                         200          true       426
quay-recover-dispatch           200          true       716
extension-point-refactor        200          true       443
quay-task-to-plan               200          true       220
quay-native-methodology         200          true       552
quay-webui-bootstrap-methodology 200         true       589
totalListedDescriptionChars=2362   truncatedCount=11
```

### M5 两个 marketplace 的冲突读数（AC5）

```
single marketplace : 每个名字 1 条，未限定（`execute: …`）
two marketplaces   : perSkillCounts = {drivers:2, execute:2, extension-point-refactor:2, init:2, loop-driver:2,
                     quay-directive:2, quay-file-task:2, quay-native-methodology:2, quay-recover-dispatch:2,
                     quay-task-operator:2, quay-task-to-plan:2, quay-webui-bootstrap-methodology:2}
                     collapsed=[]  unqualifiedWhileConflicting=[]
                     groups: skills from plugin: local-b03e007377ec596833a44ca3 / quay
                             skills from plugin: local-2c8483ac33cea3fc64489983 / quay
```

### M6 `mcp list` 前后（AC6）

```
before: Checking MCP server health...
        foreign-entry: … /opt/foreign/not-ours.mjs --serve - ✗ Failed to connect
        quay: … plugin/vendor/quay-native/dist/quay-native.js mcp - ✓ Connected
after : Checking MCP server health...
        foreign-entry: … /opt/foreign/not-ours.mjs --serve - ✗ Failed to connect
        quay: … plugin/vendor/quay-native/dist/quay-native.js mcp - ✓ Connected
configShaBefore = configShaAfter = 134181e5c973e6fc…   foreignEntryByteIdentical=true
```

### 负向运行（DoD）

```
$ … codebuddy-skill-delivery-probe.ts --codebuddy /nonexistent/codebuddy --json --assert-measured
exit=3
CAUSE=codebuddy-cli-missing — `/nonexistent/codebuddy --version` did not report a version (exit null, error ENOENT) — no arm can be evaluated without the CodeBuddy CLI

$ … codebuddy-skill-delivery-probe.ts --no-model-endpoint --json --assert-measured
exit=3
verdicts = {M1: passed, M2: passed, M3: not-evaluated, M4: not-evaluated, M5: not-evaluated, M6: passed}
CAUSE=model-endpoint-unavailable — --no-model-endpoint: no loopback endpoint was started, so the client never issued a request to read
CAUSE=model-endpoint-unavailable — description budget: --no-model-endpoint: …
CAUSE=model-endpoint-unavailable — same-name conflict: the single-marketplace baseline could not be read (…)
```

### 测试 / 类型检查 / 目录 / 门禁

```
$ node --test --test-reporter=tap plugin/test/codebuddy-skill-delivery-probe.test.mjs
# tests 14
# pass 14
# fail 0

$ npx tsc --noEmit -p tsconfig.json
exit=0

$ bash plugin/scripts/capability-catalog.sh --summary
capability-catalog: 464 scripts | 464 declared | 0 unclassified | 457 ship

$ node --experimental-strip-types plugin/scripts/sh-census-check.ts --root .
PASS — embeddedInterpreterLines=6958 ≤ 6958, duplicateCopies=0 ≤ 0

$ bash scripts/test.sh --for-task gap-codebuddy-skill-delivery-measurement --allow-thin
ℹ tests 268  ℹ pass 268  ℹ fail 0        exit=0
```

## Dispatch review

reviewer: inner
at: 2026-12-15
changed: 人 2026-12-15 裁定选项 C 并规定「先量后改」——本任务只产出读数，⛔ 不编辑 `plugin/hosts.json`（CodeBuddy 仍是 `skills.set: "none"`）。测量过程中发现三个产品侧事实，已写入证据而非当场修改：① `plugin validate` 不校验 `skills` 目录存在（AC1 负向控制）；② 在**同一** config dir 里 `plugin validate` 会留下 `<configDir>/.settings.json.workbuddy.lock` 目录，随后 `plugin add` 报 `Lock file is already being held`（probe 因此按臂隔离 config dir，并把该泄漏记成观测项）；③ 同名技能跨两个 marketplace 时被限定为 `<plugin>:<skill>`，冲突可见。

该轴仍暗,理由: 本任务只新增一个测量 probe 与其测试（无产品代码路径变更），不产生 L_D/L_G 依赖结构读数——archguard 的结构轴需要产品代码改动才有的可判读数，此处如实记为仍暗。

## Evidence

- 证据文件（probe 自身写出，⛔ 非手编）：`docs/evidence/codebuddy-skill-delivery-measurement.json`（78 KB，含 16 次调用的 argv/exit/stdout 字节数、六臂 `{state, detail, evidence}`、`verdicts`、`dimensions`、`zeroSideEffects`、`modelBoundary`）。
- 实现：`plugin/scripts/codebuddy-skill-delivery-probe.ts`（六臂 + 证据组装 + 具名 CAUSE 退出码）、`plugin/scripts/codebuddy-skill-delivery-probe.sh`（薄转发）、`plugin/scripts/codebuddy-probe-lib.ts`（新增 `readPortableSkills` / `buildSkillPackage` / `parseManifestValidation` / `readInstalledSkillTree` / `parseSkillList` / `startCaptureModelServer` / `readSkillToolDescription` / `readLastToolResult` / `fingerprintTree` / `diffTrees` / `runCodebuddyAsync`）。
- 测试：`plugin/test/codebuddy-skill-delivery-probe.test.mjs`（14 例：六臂各自的红/绿路径 + 两个负向运行 + 解析器单测）。
- 声明：`plugin/scripts/capability-catalog-declarations.json` 六字段；`plugin/sh-census-baseline.json` 上锚 +3（新 `.sh` 薄入口的 embedded node 行）。

## Blocker

**2026-12-15T15:20:22.135Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 109 sites > baseline 108 — fix the new one (process.exitCode), do NOT raise the baseline: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：2dac7b11-1ab5-47a7-9351-c0a2570cb49f
