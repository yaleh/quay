---
id: gap-goal926-carrier-batch-readiness-lease-settlement
title: GOAL-926 的三条基础载体（readiness / lease-liveness /
  settlement-recovery）：AC-1033 / AC-1037 / AC-1038
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
---
**type:** proposal

## Proposal

AC-1067 红臂今天 exit 1：六条 exit-named AC 仍 draft，carrier 在 canonical 缺席、在 goal/GOAL-926 存在。先落三条基础载体：AC-1033（readiness check）、AC-1037（lease/liveness）、AC-1038（settlement/recovery）；G2 承接 AC-1039/1040/1041。

## AC

- [ ] AC1｜三条载体存在：`scripts/analysis/goal926-claim-readiness-check.mjs`、`plugin/test/claim-lease-liveness.test.mjs`、`plugin/test/claim-settlement-recovery.test.mjs`；各自 AC criterion 从 goal store 读出后 exit 0，且各带一条具名负臂 exit 1（贴 exit code 与首句）。
- [ ] AC2｜逐条激活 AC-1033/1037/1038；`goal show` 读回 active，`goal check --staleness` 不再报 `uncertifiable-executed-artifact`。
- [ ] AC3｜AC-1067 重跑：`goal show AC-1067 --json` 的 criterion 在 cwd=主检出 exit 1 且只再点名剩余三条 draft（AC-1039/1040/1041），不再点名 1033/1037/1038；贴改前/改后 stderr。
- [ ] AC4｜未改 GOAL-926 正文/退出条件；`git diff --name-only develop...HEAD` 只含 Touches。

## DoD

真实落地 = 三个载体可执行、三条 AC active、AC-1067 的红臂从 6 条缩到 3 条。测试文件存在或绿了不算。

## Touches

- scripts/analysis/goal926-claim-readiness-check.mjs (new)
- plugin/test/claim-lease-liveness.test.mjs (new)
- plugin/test/claim-settlement-recovery.test.mjs (new)
- goals/AC-1033-audit-shared-claim-remote-readiness.md
- goals/AC-1037-renew-leases-and-judge-owner-liveness.md
- goals/AC-1038-settle-claims-and-recover-crashed-attempts.md
- tasks/gap-goal926-carrier-batch-readiness-lease-settlement.md
