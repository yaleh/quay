---
id: gap-ac1065-final-audit-freeze-and-rerun
title: AC-1065 终局审计 (1)：冻结四条被审计路径后在最后提交之后独立派发一次审计并重取 pass
status: ready
labels:
  - gap
  - goal927
  - audit
parent: null
children: []
extra:
  schema: plan
  goal: GOAL-927
goal_ac: AC-1065
---
**type:** plan

## Context

2026-12-27 人裁：AC-1065 的终局独立审计口径选 **(1) 冻结 + 一次终局审计**。当前 AC-1065 是 `achieved` 但判据红：审计载体 `docs/evidence/goal927/independent-audit.json` 的 `generatedAt=2026-12-26T20:14:58Z`，记录 meter 在 `d359293d`；而 `goal/GOAL-927` 上 meter 已到 `0458cc03e`（2026-12-27T06:16:01Z，+701/-166），所以 `stale-audit-binding`。本任务只做一件事：把四条被审计路径冻结在现行提交，之后独立派发一次审计，重取一份 `generatedAt` 晚于它们全部提交时刻的载体，让 AC-1065 的 criterion 重新 pass。

## Proposal

在 2026-12-27 人裁 (1) 下，本任务冻结四条被审计路径，随后独立派发一次终局审计，重生成 `docs/evidence/goal927/independent-audit.json` 并让 AC-1065 criterion 重新 pass；不 merge GOAL-927/GOAL-926 到 develop。

## Plan

1. **冻结四条被审计路径**（以 `goal/GOAL-927` 上的 `git log -1 --format=%H -- <path>` 为准）：
   - `packages/quay/src/core/branch-model.ts` = `b21572783e948d7d0ec865e69c6eb8b8aaf82494`
   - `packages/quay/src/domain/execution-branch-policy.ts` = `b91e87186c35137a62206cdb50dc6bddb59e9f27`
   - `packages/quay/src/init.ts` = `46832d14f30599c3a5278ea304d78318f03f9caf`
   - `scripts/analysis/goal927-branch-model-acceptance.mjs` = `0458cc03ea36032945a7ac720a785a27e83ebbf2`
   在本任务落地期间（直到新审计载体写出并 gate pass）不再向这四条提交；任何仍会改 meter 的在飞任务必须先完成或显式排除（读写前核 `git log -1`）。
2. **独立派发一次审计**（auditor 不得是这四条的实现者链；`auditor.dispatchedBy` 不得出现在 `implementer.tasks` 中）。审计必须在最后一条路径提交之后运行，`generatedAt` 严格晚于四条提交时刻的最大值（当前为 `2026-12-27T14:16:01+08:00`）。
3. **重生成** `docs/evidence/goal927/independent-audit.json`（以及 `provenance/audit-commands.log` / `negative-controls.log`），使 `auditedPaths[*].commit` 与第 1 步四条逐字相等；`auditedTip` 是审计真正读取的 goal 树 tip；`conclusion.verdict` 仍为 `final-independent-audit-pass`。
4. **重跑 AC-1065 的 criterion**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1065 --root /data/home/yale/work/quay` ⇒ `verdict: pass`，贴事件 `id` / `timestamp` / `payload.treeSha` / `payload.reason`。
5. **负控制不降级**：用既有 `scripts/analysis/goal927-independent-audit-verify.mjs` 重跑 stale-binding / pre-implementation / fixture-primary / fixture-isolated 四条，每条必须把 live criterion 打红；贴 exit code 与首句。

## AC

- [ ] AC1｜冻结读数（机械）：贴 `git log -1 goal/GOAL-927 --format='%H %cI' -- <path>` 四条，分别等于 `b21572783e948d7d0ec865e69c6eb8b8aaf82494` / `b91e87186c35137a62206cdb50dc6bddb59e9f27` / `46832d14f30599c3a5278ea304d78318f03f9caf` / `0458cc03ea36032945a7ac720a785a27e83ebbf2`；并在新审计写出前再次复核四条未移动（贴同一命令的第二次输出）。
- [ ] AC2｜新审计载体（机械 + 真实）：`docs/evidence/goal927/independent-audit.json` 的 `generatedAt` 可解析且严格晚于四条路径的 `committedAt` 最大值；`auditedPaths` 恰四条且逐条 `path` / `commit` 与 AC1 相等；`auditor.mode` / `dispatchedBy` / `implementerRead` 在场且 `implementerRead=false`，`dispatchedBy` 不在 `implementer.tasks` 中；`auditedTip` 是 40-hex；`primaryCheckout` 是主检出且不在 develop；`isolatedTask` 是真实 `quay-worktrees/` 任务且其 landing commit 在审计树上。贴 JSON 关键字段与 `git cat-file -e` 读数。
- [ ] AC3｜AC-1065 真实 pass：`goal gate AC-1065` ⇒ `verdict: pass`，贴 canonical `.quay/gate-events.jsonl` 新增事件原文（`gate=goal`、`item_id=AC-1065`、`payload.treeSha` 匹配 `^[0-9a-f]{40}$`、`payload.reason` 含 `acceptance passed`），并贴 `goal_get AC-1065` 的 status。
- [ ] AC4｜负控制可打红：`goal927-independent-audit-verify.mjs` 的四条负控制逐条 exit 非 0，分别点名 `stale-audit-binding` / `pre-implementation-audit` / `fixture-primary` / `fixture-isolated`；贴命令、exit code、首句。⛔ 不把「四条都在」写成通过，必须看到每条各自打红。
- [ ] AC5｜边界：`git diff` 只含本任务 Touches（审计载体与 provenance、任务体）；`AC-1065` 的 `criterion` / `expect`、`GOAL-927` 退出条件、其余 AC 记录零改动；`git diff -U0 -- goals/` 为空。贴 `anti-drift-touches-check.ts` 的 `ANTI-DRIFT OK` 行与 `git diff --name-only`。

## DoD

真实落地 = 四条被审计路径在冻结提交上不再移动 + 一份 `generatedAt` 晚于它们全部提交、独立派发、读真实主检出与真实隔离任务落地的审计载体 + AC-1065 criterion 在 goal 树上真实 `pass` + 四条负控制各自打红。⛔ 不以「重跑一次审计脚本」本身算；⛔ 不以 `--force`、改 `expect`、改退出条件、或把审计 `generatedAt` 写成未来时间算；⛔ 不 merge GOAL-927 到 develop（用户 2026-12-27 明示 GOAL-926 暂不合并；GOAL-927 的合并仍由用户后续决定）。

## Touches

- docs/evidence/goal927/independent-audit.json (new)
- docs/evidence/goal927/independent-audit.provenance/audit-commands.log (new)
- docs/evidence/goal927/independent-audit.provenance/negative-controls.log (new)
- scripts/analysis/goal927-independent-audit-verify.mjs (new)
- tasks/gap-ac1065-final-audit-freeze-and-rerun.md
