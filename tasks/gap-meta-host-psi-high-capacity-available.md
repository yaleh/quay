---
id: gap-meta-host-psi-high-capacity-available
title: full-suite-runner-s12 AC1 still injects a CPU-only refusal the
  capacity-admission gate no longer honours
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
After the landed host-PSI capacity-admission gate (032e9611c) a high host cpu avg10 with mem/load in band is GO (`host-psi-high-capacity-available`); 1b70bd080 realigned full-suite-runner-s02 but left full-suite-runner-s12:197-208 injecting RESOURCE_GATE_TEST_CPU_AVG10=84.77 with LOAD_OVERRIDE=1 and asserting a non-zero exit, so the file is deterministically red and reds AC-964's acceptance command (the previous round's item for exactly this was rejected only for an unresolvable evidenceKey).

本轮读数（divergences.AC-964.reason）= `"acceptance failed (exit 1) — … [truncated, 5957 chars of stdout omitted] anonymous> (file:///data/home/yale/work/quay/plugin/test/full-suite-runner-s12.test.mjs:208:12) at process.processTicksAndRejections (node:internal/process/task_queues:104:5) at async Test.run (node:internal/test_runner/test:1409:7) at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) { generatedMessage: false, code: 'ERR_ASSERTION', actual: 0, expected: 0, operator: 'notStrictEqual', diff: 'simple' }"`，采于 2026-12-11T13:19:33Z，由 meta-driver 机械采集。
涉及机制关键词：`host-psi-high-capacity-available`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/full-suite-runner-s12.test.mjs` ⇒ The file exits 0: its AC1 WAIT case drives the hard LOAD gate the current contract honours (CALLER_SCOPE=worktree, WORKTREE_NODE_TESTS=0, NPROC=4, LOAD_OVERRIDE=8 — the exact s02 recipe) rather than deleting the case, and the shard-parallel/invalid-shard-count assertions are unchanged.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/test/full-suite-runner-s12.test.mjs`
- `tasks/gap-meta-host-psi-high-capacity-available.md`