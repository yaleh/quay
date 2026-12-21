---
id: gap-goal926-carrier-batch-base-three
title: GOAL-926 的三条基础载体（AC-1034 identity / AC-1035 admission / AC-1036 fence）先落地并逐条激活
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
---
**type:** proposal

## Proposal

GOAL-926 的九条判据 AC-1033..AC-1041 仍是 draft，九个 criterion 载体今天全部 absent；`criterion-capability.ts` 的 `uncertifiable-executed-artifact` 因此每轮拒绝 draft→active。先落最基础的三条载体，让 AC-1034/1035/1036 各自可激活；后续 lease/settlement（1037/1038）与 shadow/multicheckout（1039/1040/1041）再分批。⛔ 不用新增 AC、放宽证据门槛或手工激活判据载体不存在的 AC 来消除 insufficient。

## AC

- [ ] AC1｜三条载体存在且可执行：`plugin/test/worker-claim-identity.test.mjs`、`plugin/test/worker-claim-admission.test.mjs`、`plugin/test/claim-fenced-landing.test.mjs`；各自 `node --test` exit 0，且 AC-1034/1035/1036 的 criterion 从 goals 读出后逐条 exit 0。
- [ ] AC2｜负臂可打红：三条 criterion 各自至少一个具名负控（同 task 两个 owner / 重叠 Touches 同时获准 / 旧 generation 晚到 landing），逐臂贴 exit 1 与 stderr 首句；⛔ 只报「全部通过」。
- [ ] AC3｜逐条激活：三条 AC 从 draft→active 各落一条 goal statusLog；激活后 `quay goal check --staleness` 不再把这三条读作 `uncertifiable-executed-artifact`。贴 statusLog 与 capability 读数。
- [ ] AC4｜未越界：不改 AC-1037..AC-1041 的载体；不改 GOAL-926 退出条件；`git diff --name-only develop...HEAD` 只含本任务 Touches。

## DoD

真实落地 = 三个载体在 goal 分支上真的存在并可执行，三条 AC 各自被 goal store 激活，且负臂能打红。测试文件存在或「绿了」不算。

## Touches

- tasks/gap-goal926-carrier-batch-base-three.md
- plugin/test/worker-claim-identity.test.mjs (new)
- plugin/test/worker-claim-admission.test.mjs (new)
- plugin/test/claim-fenced-landing.test.mjs (new)
- goals/AC-1034-propagate-unique-attempt-and-claim-identity.md
- goals/AC-1035-gate-worker-driver-spawn-on-claim-admission.md
- goals/AC-1036-fence-fan-in-by-claim-generation.md
