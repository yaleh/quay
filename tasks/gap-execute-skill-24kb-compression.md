---
id: gap-execute-skill-24kb-compression
title: execute 技能压到 24KB 以下：历史 Gaps 移入 references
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

plugin/skills/execute/SKILL.md 为 29234 B，其中 ## Gaps (honestly declared) 占 19496 B（67%），内容是 iteration 1-9 的逐轮历史叙事（QN-017/QN-020/QN-022 等），不是执行指令。agy 1.5.22 实测只加载 skill body 的前 24000 B，因此 execute 在 agy 上会被截断。执行记录（meta-cc）显示 quay:execute 只在 quay 仓被显式调用 1 次（2026-12-06，gap-driver-activation-fast-safety），消费项目 0 次，历史段不在热路径。

## Plan

1. 在 canonical source packages/quay-native/skills/execute/SKILL.md 删除逐轮 Gaps 叙事，移入 references/iteration-history.md。
2. 正文保留约 1.2KB 的 Current open gaps：无 subagent-dispatch；epic integration-accept 失败子例仍未实际触发；其余指向 reference。
3. 两段 Intro 历史注记并入 reference，正文留一行指针。
4. plugin/scripts/sync-vendor.sh 从只复制 SKILL.md 改为复制 SKILL.md + references/（或整目录），否则下一次 sync 覆盖。
5. 重新生成 plugin/skills/execute/SKILL.md 与 plugin/skills/execute/references/iteration-history.md。

## AC

- [x] wc -c plugin/skills/execute/SKILL.md 小于 24000。
- [x] bash plugin/scripts/sync-vendor.sh --check 绿；execute 的 SKILL.md 与 references 均与 package 源一致。
- [x] host-parity-check 的 agy.skillBodyLimit 不再列出 execute。
- [x] references/iteration-history.md 存在且含 QN-017/QN-020/QN-022 等关键编号（抽查，不是全文搬运检查）。
- [x] 新增测试钉住 execute 正文大小上限与 reference 存在性。

## DoD

execute 正文不超过 24000 B，历史内容在 reference 中可查，canonical source 与 plugin 副本同步；agy 不再截断该技能。

## Touches

- tasks/gap-execute-skill-24kb-compression.md
- packages/quay-native/skills/execute/SKILL.md
- packages/quay-native/skills/execute/references/iteration-history.md
- plugin/skills/execute/SKILL.md
- plugin/skills/execute/references/iteration-history.md
- plugin/hosts.json
- plugin/scripts/sync-vendor.sh
- plugin/test/execute-skill-size.test.mjs

## Dark axis (ADR-007)

该轴仍暗,理由:本任务只把 markdown 历史叙事移入 skills/execute/references/ 并调整 sync-vendor 的镜像范围，无 TS 包源码改动、无模块/依赖边变化，L_D/L_G 无本任务可归因的数值读数。

## Blocker

**2026-12-07T10:02:41.689Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
- run_id：wk-prod-anchor
- session_id：055f8d58-fce4-4728-b050-8f4e019c964a
