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
- [x] `node --test plugin/test/full-suite-runner-s12.test.mjs` ⇒ The file exits 0: its AC1 WAIT case drives the hard LOAD gate the current contract honours (CALLER_SCOPE=worktree, WORKTREE_NODE_TESTS=0, NPROC=4, LOAD_OVERRIDE=8 — the exact s02 recipe) rather than deleting the case, and the shard-parallel/invalid-shard-count assertions are unchanged.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
**根因（读代码，不猜）**：`plugin/scripts/resource-gate.sh` 的 verdict 段现在只在四种情形 WAIT —— cpu PSI **不可读**（fail-closed）、`mem_wait`、`load_wait`、以及 priority 为假时的主仓优先。`cpu_wait` 单独为 1 已不构成拒绝：直接落到 `VERDICT=GO / CLASSIFICATION="host-psi-high-capacity-available"`。因此旧 fixture（CPU_AVG10=84.77 + LOAD_OVERRIDE=1，mem 4000 在 2048 门槛之上）是一轮 **GO**，runner 真的跑起来并退出 0 ⇒ `assert.notEqual(code, 0)` 恒红。上一轮加的 `RESOURCE_GATE_OWN_IDLE:"0"` 不解决问题：`own_idle` 现在只进 JSON/telemetry，**不参与 verdict 判定**，该 kill-switch 已退役。

**修法（不删用例，不新建机制）**：把 AC1 WAIT 用例的 env 换成 s02 AC3-WAIT 的同一套硬 load 闸 recipe —— `CALLER_SCOPE=worktree`、`WORKTREE_NODE_TESTS=0`、`NPROC=4`、`LOAD_OVERRIDE=8` ⇒ `8 >= 4×2` ⇒ `load_wait=1` ⇒ `WAIT / overload-window`。高 `CPU_AVG10=84.77` **保留**为这一对照的另一半（高 PSI 本身不再拒绝）；temp root 不是 linked worktree，runner 会给闸传 `--main-repo-priority`，故必须把 fixture 标成 worktree caller 才走硬 load 闸。shard-parallel / invalid-shard-count 三条断言未改。

**实测读数**（worktree `/home/yale/work/quay-worktrees/gap-meta-host-psi-high-capacity-available`）：
- 修前：`node --test plugin/test/full-suite-runner-s12.test.mjs` ⇒ tests=9 pass=8 fail=1，失败点 `full-suite-runner-s12.test.mjs:208` `notStrictEqual actual:0 expected:0` —— 与本任务记录的 divergence 逐字一致。
- 修后：同一命令 ⇒ tests=9 pass=9 fail=0，exit 0。
- AC-964 前半（同一 worktree）：`node --test plugin/test/suite-scheduler.test.mjs plugin/test/full-suite-runner-s12.test.mjs` ⇒ tests=36 pass=36 fail=0，exit 0。
- 负控制（DoD 第 1 条「判据能取假」）：把 `plugin/scripts/full-suite-runner.ts:3313` 之后 WAIT 分支的 `return 1;` 改成 `return 0;` ⇒ **恰好这一条**用例变红（tests=9 pass=8 fail=1），其余 8 条仍绿；改回后 `git status` 只显示被修的测试文件。
- scoped 门（driver fan-in 的同一条）：`bash scripts/test.sh --for-task gap-meta-host-psi-high-capacity-available --allow-thin` ⇒ exit 0；`worker-driver.ts --verify-run` ⇒ `{"exitCode":0,"classification":"green","mustFix":[]}`。
- anti-drift：`anti-drift-touches-check.ts --task … --merge-target develop` ⇒ `1 actual file(s), all within declared Touches`。

## ADR-007 暗轴（L_D）
- L_D import-graph-check (scoped gate, 2026-12-11): valueSccs=0 typeSccs=0 reverseEdges=0, files=675 edges=1990, headBaseline valueSccs=0 typeSccs=0 reverseEdges=0, verdict PASS

## Touches
- `plugin/test/full-suite-runner-s12.test.mjs`
- `tasks/gap-meta-host-psi-high-capacity-available.md`