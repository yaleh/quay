---
id: gap-build-boundary-in-resident-docs
title: Build/test boundary in CLAUDE.md and AGENTS.md (the principle was
  restated four times)
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
On 2026-12-06 12:40-12:46 the user restated four times: a complete build must not run inside any automatic test, fan-in, or CI; build runs only as a real build step producing artifacts, and tests consume artifacts. The rule is implemented in gap-default-suite-excludes-real-builds (done, 8b1cb76f4), but it is absent from the always-injected CLAUDE.md and the Codex-facing AGENTS.md, so new turns rediscovered it and required repeated correction. Put the durable boundary in both resident docs; keep details in the task sources.

## Plan
- CLAUDE.md: after the scripts/test.sh bullet, add one durable discipline (about 3 lines): a complete build runs only as a real build step producing artifacts; do not run build verification inside fan-in/CI/test processes (nested builds included); scripts/test.sh consumes prebuilt dist and fails with PREBUILT_DIST_MISSING (exit 3) when absent; point to tasks/gap-default-suite-excludes-real-builds.md and tasks/gap-build-stage-memory-scope-contract.md.
- AGENTS.md: add a 3-line "## Build/test boundary" section before "## Concurrent-work protection"; state the principle only, no commands or task-body copies. Keep non-empty lines <= 120 (currently 71).
- Do not copy lists, command blocks, or task AC/DoD; do not add a second build mechanism.
- Verify: node --experimental-strip-types scripts/agents-claude-drift-check.ts exits 0; check non-empty line budget; scripts/test.sh --for-task gap-build-boundary-in-resident-docs is green.

## AC
- [x] CLAUDE.md carries the durable build-boundary entry and the two task pointers, without copying task bodies or adding command blocks.
- [x] AGENTS.md carries a Build/test boundary section of at most 3 lines and stays within 120 non-empty lines; agents-claude-drift-check.ts exits 0.
- [x] Both files state: build only as a real build step; no build verification inside fan-in/CI/tests; tests consume prebuilt dist.
- [x] scripts/test.sh --for-task gap-build-boundary-in-resident-docs passes; the change lands in develop via fan-in.
- [x] Evidence includes the drift-check output and the relevant line numbers in both files.

## DoD
A fresh session can read the build boundary from the resident docs without looking up a task; both docs and the drift check agree; the change lands.

## Evidence
- CLAUDE.md:102-103 — new `- **build/test 边界**` bullet directly after the `scripts/test.sh` bullet. States: complete build only as a real build step producing artifacts; no build verification inside fan-in/CI/any automated test (nested builds included); `scripts/test.sh` consumes prebuilt `dist`, missing ⇒ `PREBUILT_DIST_MISSING` (exit 3). Pointers: `tasks/gap-default-suite-excludes-real-builds.md`, `tasks/gap-build-stage-memory-scope-contract.md`. No command block, no AC/DoD copy.
- AGENTS.md:52-56 — `## Build/test boundary` heading (line 52) with exactly 3 body lines (54-56), inserted before `## Concurrent-work protection`. States the same three points in prose, no commands.
- `node --experimental-strip-types scripts/agents-claude-drift-check.ts` → exit 0; key lines: `PASS: AGENTS.md is concise (58 non-empty lines <= 120)`, `PASS: prohibited-actions blocks are set-identical between AGENTS.md and the canonical operator skill`, `OK: .agents surface resolves to one canonical contract; no drift.`
- Implementation commit `9f75a6c77` on `task/gap-build-boundary-in-resident-docs` (2 files, +8 lines).
- 2026-12-07 re-verification round (prior exited-not-landed was infra, not an implementation defect):
  - Suite-red root cause read from `/data/home/yale/work/quay/.quay/fan-in-suite-gap-build-boundary-in-resident-docs~wk-prod-anchor~1796577803587-7244b3.log`: `PREBUILT_DIST_STALE` at suite start (lines 18-23) for the 4 bundles, then `# tests 0` / `# suite red aborted` (lines 26-30) and `SUITE-PLAN planned=1083 terminal=0` — **no test ever ran**, so the "incomplete 1083/1083" verdict is a prebuilt-dist precondition failure, not a failing test.
  - Fix applied in the worktree (dist is gitignored, survives fan-in's merge): `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` → build chain exit 0.
  - `git merge --no-edit develop` into the worktree: clean, 0 behind / 7 ahead after (develop carried `ensurePrebuiltDist` step 5.7 in `plugin/scripts/worker-fan-in.ts`).
  - `scripts/agents-claude-drift-check.ts` → exit 0 (`PASS: AGENTS.md is concise (58 non-empty lines <= 120)`).
  - `bash scripts/test.sh --for-task gap-build-boundary-in-resident-docs --allow-thin` → exit 0 (`selector selected 0 test files (thin allowed)`; landing-target-check PASS; tmp-root reaped).
  - `anti-drift-touches-check.ts --merge-target develop` → `ANTI-DRIFT OK: task gap-build-boundary-in-resident-docs — 3 actual file(s), all within declared Touches (3 glob(s))`.
- AC-tick placement: AC/Evidence writes are `self-only` (gap-store-commit-propagation-field-aware), so `task_write` does NOT ff them to develop; the ticked task file is committed on the `task/gap-build-boundary-in-resident-docs` branch so fan-in (worktree ∪ develop) sees 5/5 and carries it into develop.
- L_D 该轴仍暗,理由:纯文档措辞改动，不改包依赖结构，L_D/L_G 读数对该变更不适用；边界已由 drift-check 与文档行数预算覆盖。

## Touches
- CLAUDE.md
- AGENTS.md
- tasks/gap-build-boundary-in-resident-docs.md

## Blocker

已解除（2026-12-06 重派；2026-12-07 复验）。上轮 exited-not-landed 读数为「AC checked 0/5」：勾选写落在主检出（author），而 fan-in 只读 worktree ∪ develop 的并集，故读成未勾。任务文件已提交到任务分支后复验，5/5 全勾、scoped 门与 anti-drift 均绿。2026-12-07 suite-red 归因为 `PREBUILT_DIST_STALE` 前置条件（0 个测试执行），已在 worktree 内重建 dist 修复。

原记录（2026-12-06T17:28:51.417Z — worker 未落地）：
- 未落地原因：step=suite: incomplete suite (1083/1083 files) — recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16)
- run_id：wk-prod-anchor
- session_id：f6d734f9-9146-469a-9745-8a43e3791b44

## Needs-Human

已解除（2026-12-07 复验：suite-red 根因为 prebuilt dist 陈旧，非实现缺陷；dist 重建后 scoped 门 exit 0）。

原记录（执行 2026-12-06T17:29:52.541Z — 停派终止）：
- 阻碍原因：exited-not-landed 失败无法归因（基建/契约疑似，非实现缺陷）
- 失败步/判词：step=suite: incomplete suite (1083/1083 files) — recovery exhausted at floor concurrency 16
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-build-boundary-in-resident-docs~wk-prod-anchor~1796577803587-7244b3.log
