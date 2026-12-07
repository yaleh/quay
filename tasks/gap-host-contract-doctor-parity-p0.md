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

- [ ] node --experimental-strip-types plugin/scripts/host-doctor.ts --json 对每个宿主输出独立 verdict，退出码属于 {0,1,3}；缺失 CLI 或不可读记录报 not-evaluated，不报 compatible。
- [ ] node --experimental-strip-types plugin/scripts/host-parity-check.ts --json 逐条枚举失败项（名称 + 条数），不是单布尔；当前基线至少能枚举 agy 1/12、12/12 缺 Host mapping、init/execute 超 24KB。
- [ ] bash plugin/scripts/capability-catalog.sh --summary 输出 0 unclassified。
- [ ] 两个测试文件的负臂：注入缺失/坏输入时红，恢复后绿；测试名与断言可读。

## DoD

P0 的声明与两个只读仪器已提交；两个命令可直接运行并给出三值读数；测试绿；本任务不安装、不改写任何宿主配置。基线读数写入任务 Evidence 段（引用 .quay/host-parity-p0/*.json）。

## Touches

- tasks/gap-host-contract-doctor-parity-p0.md
- plugin/hosts.json
- plugin/scripts/host-doctor.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/host-doctor.test.mjs
- plugin/test/host-parity-check.test.mjs
