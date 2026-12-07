---
id: gap-host-verification-parity
title: 三宿主对等验证接入 suite：parity gate + agy probe 泛化 + 行为评估
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-skill-mapping-three-hosts
  - gap-agy-package-portable-skills-and-install
---
## Proposal

P0 的 host-parity-check 目前是独立脚本，未接入 suite；agy-compat-probe 硬编码只验证 quay-task-operator 一个技能；agy 没有行为级评估。结果是“仓库对等”与“agy 真实行为”都不在每轮或发布验证里，漂移只能靠人跑。

## Plan

1. host-parity-check 接入 runner-static-gate.ts / scripts/test.sh 的 static tier；加负臂（agy 缺技能、超 24KB 必须红）。
2. agy-compat-probe.ts 从硬编码单技能改为遍历 hosts.json 的可移植集；仍保持 compatible/incompatible/not-evaluated 三值。
3. 新增 plugin/test/agy-recover-dispatch-live.test.mjs（QUAY_TEST_LIVE_AGY=1，默认 skip 且理由非空），至少覆盖拒绝越权写与 gate 拒绝分诊。
4. codex-stage1-selfcheck.sh / agy-stage1-selfcheck.sh 读 hosts.json，不再维护第二份技能清单。

## AC

- [ ] static gate 每轮运行 host-parity-check；注入 agy 缺技能或超 24KB 时红，恢复后绿。
- [ ] agy-compat-probe --json 报告可移植集的每个技能 verdict（或明确 not-evaluated），不是只报一个。
- [ ] live eval 未设 env 时 skip 且退出 0，skip 理由非空；设置后真实 agy agent 跑通。
- [ ] 两个 selfcheck 的技能清单来自 hosts.json（grep 无第二份硬编码列表）。

## DoD

仓库对等检查进入 static gate；agy 的技能交付与行为都有可执行读数；selfcheck 与 probe 无第二份清单。

## Touches

- tasks/gap-host-verification-parity.md
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/codex-stage1-selfcheck.sh
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/test/agy-recover-dispatch-live.test.mjs
- scripts/test.sh
