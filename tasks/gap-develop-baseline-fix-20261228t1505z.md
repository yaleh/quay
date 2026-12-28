---
id: gap-develop-baseline-fix-20261228t1505z
title: develop 基线连续 3 次非 clean（33 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 64fce833020f2d280620f9b5532d3179125680b3
  nonCleanSince: 2026-12-28T15:05:51.000Z
  consecutiveNonClean: 3
  ageMinutes: 33
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-28T15:05:51.000Z`，年龄 33 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=64fce833020f2d280620f9b5532d3179125680b3，evaluatedAt=2026-12-28T15:39:49.644Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-28T15:23:00.024Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261228t1505z.md
- plugin/test/select-tests-for-touches.test.mjs
- plugin/scripts/scan-scope-declarations.json

## AC（draft）
- [x] `node --test plugin/test/select-tests-for-touches.test.mjs` 在 develop（+ 本修复）上全绿 —— 修后 `--scan-scope-audit`：detected 57 = declared 53 + exempt 4，unclassified 0（exit 0）；该文件 tests 35 / pass 35 / fail 0（原先红的 AC3 已转 PASS）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
该轴仍暗,理由: 本次改动只往 scan-scope-declarations.json 加一条数据条目，不新增也不改动任何 TS 源或 import 边，依赖图结构在本改动上不可能变化；archguard 现有 scope 自报 stale（快照早于 HEAD），不据此给读数

## Evidence
- **红 → 绿根因**：commit `3046ee241`（test: ratchet for the read-UTF-8-or-null body）新增 `plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs`，但未登记进 `plugin/scripts/scan-scope-declarations.json` ⇒ `select-tests-for-touches.ts --scan-scope-audit` 判它 `unclassified: 1` ⇒ AC3 的完备性断言（declared + exempt = detected）失败。
- **归位判断（declared 而非 exempt）**：该测试的 live-tree 分支 `fs.readdirSync(plugin/scripts)` 枚举全部 `*.ts`，新脚本若重新长出一份 read-UTF-8-or-null 私有体就转红 —— 这正是「声明的活库存」而非 exemption（fixture 副本 / 归档快照）。同款先例：commit `6d5c90d96`（把 text-checker-cli-template.test.mjs 归位到同一 scope）。
- **修法**：该测试加入 `plugin/scripts/` 声明的 `tests` 列表（1 行，无逻辑改动）。
- **修后读数**（本 worktree = develop + 该 1 行）：
  - `select-tests-for-touches.ts --scan-scope-audit`：detected 57 / declared 53 / exempt 4 / unclassified 0，`OK: every scan-type test is declared or exempt`，exit 0
  - `node --test plugin/test/select-tests-for-touches.test.mjs`：tests 35 / pass 35 / fail 0，exit 0
  - AC10/AC11 需要预构建 dist（`PREBUILT_DIST_MISSING` ⇒ exit 3，与本修复无关）；已在 worktree 内用 `ensurePrebuiltDist`（fan-in 同一入口）真构建后通过 ⇒ 之前的红不是断言问题。
- **注（可区分的读法，硬规则 3b）**：Core 原生 `task check` 的 execute->done 用字面标题 `## Acceptance Criteria` / `## Definition of Done` 取值，本任务沿用 finding-shape 的 `## AC（draft）` / `## DoD（draft）`（全仓 106 个 done 任务同样如此），故 `task_check` 报 `acTotal: 0` —— 那是标题取值口径的分歧，不是「AC 全绿」也不是「AC 全红」；fan-in 的翻闸走 `fan-in-ac-completion-gate.ts` → `countCompletionCheckboxes`（shape-aware，认得 draft 变体）。