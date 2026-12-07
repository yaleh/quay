---
id: gap-host-contract-doctor-parity-p0
title: 三宿主能力契约与只读 P0 仪器（hosts.json + host-doctor + host-parity-check）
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

三宿主（Claude Code / Codex / agy）的“会话内使用 quay”能力在 2026-12-07 实测为 15 / 12 / 1 个技能；user-space 通道为 release / dev / dev；Claude 另有 12 条 project-scope pin。没有一份声明、没有一个机器侧读数、没有一个仓库侧对等检查，所以漂移不可见。P0 已产出只读仪器与声明，本任务把它们连同按新决策修正后的判据落库。

决策口径（2026-12-07）：MCP server 允许由用户级插件提供；本机当前不使用 default_tools_approval_mode；本仓 Codex dogfood 跑 plugin/vendor/quay/dist/quay.js；其它项目统一 release。

## Plan

1. 落 plugin/hosts.json：12 可移植 + 3 Claude-only + 三宿主 skills/MCP/安装/验证/文档声明 + agy 24KB 限制。
2. 落 plugin/scripts/host-doctor.ts：Claude/Codex/agy 三适配器，三值输出，只读。
3. 落 plugin/scripts/host-parity-check.ts：包交付、Host mapping、24KB、Core 无 agy 分支、验证入口。
4. 按决策修正 doctor：default_tools_approval_mode 出现即红、缺席即通过；消费项目出现 command/args 即红、无 [mcp_servers.quay] 通过；dev 仓 args[0] 必须是 plugin/vendor/quay/dist/quay.js 且 cwd 存在；dev 仓的 Claude dev channel 通过，user-scope 版本偏移作为独立读数不在 dev 仓判红。
5. 登记 capability catalog（已做），补 plugin/test/host-doctor.test.mjs 与 plugin/test/host-parity-check.test.mjs 的负臂。
6. 用本机现有读数作为基线：Claude 12 project pins / 14-of-15 / 0.31.1!=0.32.0-dev；Codex 11-of-12 + 消费项目重复声明；agy 0 plugins / 2-of-12 / init+execute >24000。

## AC

- [x] node --experimental-strip-types plugin/scripts/host-doctor.ts --json 对每个宿主输出独立 verdict，退出码属于 {0,1,3}；缺失 CLI 或不可读记录报 not-evaluated，不报 compatible。
- [x] node --experimental-strip-types plugin/scripts/host-parity-check.ts --json 逐条枚举失败项（名称 + 条数），不是单布尔；当前基线至少能枚举 agy 1/12、12/12 缺 Host mapping、init/execute 超 24KB。
- [x] bash plugin/scripts/capability-catalog.sh --summary 输出 0 unclassified。
- [x] 两个测试文件的负臂：注入缺失/坏输入时红，恢复后绿；测试名与断言可读。

## DoD

P0 的声明与两个只读仪器已提交；两个命令可直接运行并给出三值读数；测试绿；本任务不安装、不改写任何宿主配置。基线读数写入任务 Evidence 段（引用 .quay/host-parity-p0/*.json）。

## Evidence

### AC1 — host-doctor 三值读数（2026-12-07 实测）

`node --experimental-strip-types plugin/scripts/host-doctor.ts --json --workspace <ws>`，基线四工作区各 `verdict=incompatible exit=1`（`.quay/host-parity-p0/doctor-{quay-repo,intentflow,falcon,personal-dsi}.json`）：

| 工作区 | claude | codex | agy |
|---|---|---|---|
| quay-repo | noProjectScopePins, installedSkillsMatch | installedSkillsMatch, devWorkspaceMcpSource, devWorkspaceCwd | pluginInstalled, skillsAvailable, skillBodyLimit |
| intentflow / falcon / personal-dsi | noProjectScopePins, installedSkillsMatch, versionSkewVsStableDist | installedSkillsMatch, workspaceApproval, consumerProjectMcp | pluginInstalled, skillsAvailable, skillBodyLimit |

- 每个宿主输出**独立** verdict（一处红不污染其它宿主）；exit 恒 ∈ {0,1,3}。
- 缺失 CLI（`plugin/test/host-doctor.test.mjs` 的「missing agy CLI」臂）⇒ `agy.liveMcpList`/`agy.pluginInstalled` = `not-evaluated`，整机 `not-evaluated` exit 3；不可读/损坏记录同理（两条独立测试臂）。
- 决策修正的四处判据各有正负两臂：`default_tools_approval_mode` 出现红/缺席绿；消费项目 command/args 红/无 `[mcp_servers.quay]` 绿；dev 仓 TS 入口红/`plugin/vendor/quay/dist/quay.js` 绿且 cwd 必须解析成目录；dev 仓版本偏移是读数（`readings.versionSkew.equal=false`）而消费项目同一偏移是红。

### AC2 — host-parity-check 逐条枚举（`.quay/host-parity-p0/parity.json`）

`node --experimental-strip-types plugin/scripts/host-parity-check.ts --json` ⇒ `verdict=incompatible exit=1`，三条失败项各带名称 + 条数：

- `agy.skillsDelivered` — `plugin/agy/skills/ carries 1/12; missing: quay-init, quay-file-task, quay-directive, execute, loop-driver, drivers, quay-recover-dispatch, extension-point-refactor, quay-task-to-plan, quay-native-methodology, quay-webui-bootstrap-methodology`
- `skills.hostMappingCoversAllHosts` — `12/12 portable skills do not map all hosts: …`
- `agy.skillBodyLimit` — `2 portable skill(s) exceed agy's 24000 B loader limit: init(36227), execute(29234)`

其余检查项（canonicalSource / claude / codex / core.noAgyBranch / docs / verifyEntryPoints）逐条输出 `passed`，不是单布尔。

### AC3 — capability catalog

`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `capability-catalog: 435 scripts | 435 declared | 0 unclassified | 428 ship`（exit 0）。

### AC4 — 负臂测试

`node --test plugin/test/host-doctor.test.mjs plugin/test/host-parity-check.test.mjs` ⇒ 18/18 绿（10 + 8）；每个红臂都配一条恢复臂（恢复后同一检查转绿），测试名与断言写明被注入的输入。

### 暗轴记录（ADR-007）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

### 只读性

两个仪器不安装、不写宿主配置：所有 fixture 都在 `os.tmpdir()` 下（`--home`/`--workspace`/`--root` 重定向），`plugin/test/tmp-leak-pairing-check.ts` 报 0 unpaired mkdtemp、0 leak。

## Touches

- tasks/gap-host-contract-doctor-parity-p0.md
- plugin/hosts.json
- plugin/scripts/host-doctor.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/host-doctor.test.mjs
- plugin/test/host-parity-check.test.mjs
