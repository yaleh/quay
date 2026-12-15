---
id: gap-meta-flushbookkeepingcommits
title: 簿记合批队列只活在内存：进程一死，盘上已改的 task 文件再无提交者，doc→develop 被永久拒绝
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`queueBookkeepingCommit` writes the derived annotation to the task file FIRST and holds the commit only in a module-level in-memory Map (`BOOKKEEPING_QUEUE`); if the worker driver exits or restarts between the write and `flushBookkeepingCommits`, the queued path is lost while the dirty file stays on disk. `take-develop`'s dirty-tree guard then refuses doc→develop on every tick — the round's `syncHealth` shows the result: `ffSynced: 0`, `semanticResolved: 0`, `semanticConflict: 40`, `lastDocToDevelop: "refused"` — and the refusal is debounced, so it stops even re-logging. The recovery the code claims at worker-driver.ts:8926 ("失败如实留在队列里，下一次驱动启动的轮末兜底") is structurally impossible: the queue does not survive the process. Live carrier of the wedge right now: `tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md` is tracked-dirty with exactly a cleared `## Blocker` section, and it is the single `offendingPaths` entry of the 2026-12-15T02:49:33Z refusal.

本轮读数（syncHealth.lastDocToDevelop）= `"refused"`，采于 2026-12-15T03:03:09Z，由 meta-driver 机械采集。
涉及机制关键词：`flushBookkeepingCommits`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/bookkeeping-queue-strand-recovery.test.mjs` ⇒ A fixture that clears a `## Blocker` section into a task file and then drops ALL in-memory queue state (fresh module/process) still ends with that path committed — `git status --porcelain -- tasks/` empty — so a stranded bookkeeping write can no longer wedge doc→develop across a driver restart.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## L_D / L_G（ADR-007 暗轴读数）
- L_D archguard: entitySccCount=0 directoryCycleCount=0 scopes=7（PASS — no dependency cycles in any scope）
- L_G archguard: directoryCyclesEvaluated=true scopes=7（同一份 runner 输出；本条修改在 plugin/scripts 内，未新增模块边）

采于 2026-12-15，由本 worker 在本任务 worktree 上跑 `node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <worktree>` 机械采集。

## Touches
- `plugin/scripts/driver-filters.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/test/bookkeeping-queue-strand-recovery.test.mjs`
- `.gitignore`
- `docs/carrier-registry.json`
- `tasks/gap-meta-flushbookkeepingcommits.md`

## Evidence

- 2026-12-15：上一轮 exited-not-landed 的真因不是实现缺陷，而是**新载体未登记**：本任务在 `plugin/scripts/driver-filters.ts:1631` 新增了 `.quay/bookkeeping-queue.jsonl`，而 `docs/carrier-registry.json` 未声明它 ⇒ `plugin/test/carrier-registry-completeness.test.mjs`（code ⊆ registry）红，进而被 baseline A/B 判为 task-introduced-red。
- 修复：按该 gate 的契约补登记 —— `owner: plugin/scripts/driver-filters.ts`（写者）、`readers: ["plugin/scripts/driver-filters.ts"]`（`readBookkeepingQueue` 的读面；`worker-driver.ts:8058` 只在注释里提及，不构成读面）。
- 复跑读数：`node --experimental-strip-types --test plugin/test/carrier-registry-completeness.test.mjs` ⇒ tests 7 / pass 7 / fail 0（含「谓词对已知真样本命中」的零计数对照与 stale 反向门）。

## Blocker

**2026-12-15T04:02:58.974Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 未登记的载体 / unregistered carriers (code has a carrier name that docs/carrier-registry.json does not declare — add an entry): [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/carrier-registry-completeness.test.mjs,plugin/test/carrier-registry-completeness.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：f7f592a2-9442-447f-adec-819e350e5cc7
- 2026-12-15（本次续做）：真因已定位并修复（见 `## Evidence`），待 scoped gate 复跑确认。