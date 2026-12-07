---
id: gap-init-skill-24kb-compression
title: init 技能压到 24KB 以下：安装/SPEC/fan-in 参考移入 references
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-contract-doctor-parity-p0
---
## Proposal

plugin/skills/init/SKILL.md 为 36227 B，超过 agy 的 24000 B body 上限。大块为一次性安装/升级/退休链接（8414 B）、SPEC 声明块（4286 B）、loop fan-in contract keys（4557 B）。执行记录显示 init 只被 /quay:init 显式调用 2 次（falcon 2026-11-08、ads-knowledge-space 2026-11-27），Skill 工具调用 0 次；这些内容不在热路径。

## Plan

1. 安装/升级/退休链接移入 references/host-install.md，正文留约 800B 摘要并指向 printInstallSteps 为权威输出。
2. SPEC 声明块移入 references/spec-declaration.md，正文留一行指针；已核对 spec-declaration-point-check 递归扫描 plugin/skills/**、只要求每个 SPEC basename + orchestration/SPEC- 标记。
3. loop fan-in contract keys 移入 references/loop-fan-in-keys.md，正文留约 700B 摘要。
4. 保留正文：Write surface、Arguments、Steps、REQUIRED loop keys、test_command contract。
5. 新增测试钉住 init 正文大小上限与三个 reference 的存在性。

## AC

- [x] wc -c plugin/skills/init/SKILL.md 小于 24000。
- [x] node --experimental-strip-types plugin/scripts/spec-declaration-point-check.ts exit 0。
- [x] host-parity-check 的 agy.skillBodyLimit 不再列出 init。
- [x] 三个 references 文件存在，且正文对每个 reference 写出何时必须读。
- [x] 新增测试在正文超限或 reference 缺失时红。

## DoD

init 正文不超过 24000 B；SPEC 声明仍在 plugin/skills/** 内且判据绿；安装/loop 参考可查；agy 不再截断该技能。

## Touches

- tasks/gap-init-skill-24kb-compression.md
- plugin/skills/init/SKILL.md
- plugin/skills/init/references/host-install.md (new)
- plugin/skills/init/references/spec-declaration.md (new)
- plugin/skills/init/references/loop-fan-in-keys.md (new)
- plugin/test/init-skill-size.test.mjs (new)
- plugin/test/spec-declaration-point-check.test.mjs

## Dark axis (ADR-007)

- L_D archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 verdict=PASS (archguard-runner.ts, all six scopes)
- L_G archguard: 该轴仍暗,理由:本任务只把 markdown 参考块移入 plugin/skills/init/references/，无 package 边界、继承图或模块依赖边变化

## Blocker

**2026-12-07T10:18:22.568Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 文档写明「带值 flag 的【值】必须一起消费」这条容忍义务
- run_id：wk-prod-anchor
- session_id：f3fa0bf8-ff24-4efe-b19c-07da2b5da8b3
