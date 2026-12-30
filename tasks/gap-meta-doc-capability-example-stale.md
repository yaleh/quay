---
id: gap-meta-doc-capability-example-stale
title: "Restore GOAL-932 AC-1101: make the doc's `domain-history-capabilities`
  example equal the shipping capability document again"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1101
---
## Finding
AC-1101 (GOAL-932 Q1) is `achieved` while its own criterion is red: `node scripts/analysis/domain-history-contract.mjs --check` exits 1 with 7 pass · 1 fail, the failing arm being DOCS/DOC-CAPABILITY-EXAMPLE-STALE — the fenced `domain-history-capabilities` example in docs/references/domain-history-contract.md no longer canonicalises equal to `buildCapabilitiesDocument()`. The AC's original carrier task is `done`, so no live task declares goal_ac: AC-1101 (handler absent).

本轮读数（criteria[53].verdict）= `"fail"`，采于 2026-12-30T05:15:46Z，由 meta-driver 机械采集。
涉及机制关键词：`DOC-CAPABILITY-EXAMPLE-STALE`（立案前已搜既有任务，无人认领）。

根因（本轮测得，非推断）：示例与 shipping 文档**只差一个字段** —— `kinds[1].operations[2].note`（`operation: run-task-only`）。示例仍是旧话术「task-only interim synthesis / `goal`/`commit`/`event`/`attempt`/`session-ref` 都不采集」，而 `packages/quay/src/semantic/domain-history/registry.ts:360` 已改为「scope 由每次 run 的 authority-aware artifact 决定：无 fact bundle 的 snapshot 只读 `task`，带 fact bundle 的 snapshot 把五族作为已采集族」。字段级 diff 只有这一条，其余 22 个导出 / 28 个 fixture case 全绿。

## Acceptance Criteria
- [x] `node scripts/analysis/domain-history-contract.mjs --check` ⇒ Exit 0: all eight arms pass, with the DOCS arm reading the doc's capability example field-by-field equal to the shipping document (the checker is read-only by construction, so this runs as a pure reading).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
判据实跑（worktree `gap-meta-doc-capability-example-stale`，commit `ba6de29ce` + develop 合并）：

- 修前：`domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)`，
  `FAIL DOCS DOC-CAPABILITY-EXAMPLE-STALE: example #1: differs from the shipping capability document — the doc example is STALE`
- 修后：`domain-history contract: 8 pass · 0 fail · 0 not-evaluated (exit 0)`；
  `PASS DOCS 1 report example(s) accepted by validateDomainReport; 1 capability example(s) equal to the shipping document; 2 fenced json block(s) scanned`
- 能取假的负控制（两个方向都跑过）：
  ① 示例保留旧 note ⇒ 上面那条 `DOC-CAPABILITY-EXAMPLE-STALE` 红（即本任务立案时的读数）；
  ② 把示例里的 `"isDefault": false` 改成 `true` ⇒
     `FAIL DOCS DOC-CAPABILITY-EXAMPLE-STALE: example #1: invalid (capability-default-mismatch)`（exit 1）；
  ③ 还原 ⇒ `exit 0`。⇒ 该读数会随文档内容变化，不是恒真。
- scoped 门：`bash scripts/test.sh --for-task gap-meta-doc-capability-example-stale --allow-thin` ⇒
  `ℹ tests 91 · pass 91 · fail 0`，exit 0。
- worker 侧 verify：`--verify-run` ⇒ `{"classification":"green","exitCode":0,"mustFix":[]}`。
- 机制唯一性（DoD-2）：全仓 `domain-history-capabilities` 的出现处 = 该 doc + 判据脚本 + 任务体，
  **没有任何生成器**会在别处产一份副本；漂移闸就是 DOCS 臂本身，本轮修的是它的输入（doc 示例），
  没有新建并行机制，也没有放宽判据。

## ADR-007 dark-axis
- L_G：该轴仍暗,理由:本任务只把 docs/references/domain-history-contract.md 的 capability 示例重新锚定到 shipping 文档（`git diff develop...HEAD --stat` = 1 file changed, docs only，零源码/零模块/零依赖边改动），archguard 结构轴本轮取不到与本改动相关的新读数。

## Touches
- `docs/references/domain-history-contract.md`
- `packages/quay/src/semantic/domain-history/capabilities.ts`
- `tasks/gap-meta-doc-capability-example-stale.md`

## Blocker

**2026-12-30T06:03:41.720Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：1cb566cd-40b5-4bfb-91a7-780d963b379d
