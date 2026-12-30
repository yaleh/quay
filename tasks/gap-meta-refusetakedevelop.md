---
id: gap-meta-refusetakedevelop
title: Every semantic doc→develop round must record a terminal even when its
  refusal is debounced
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
refuseTakeDevelop returns without writing any event when the same reason+offendingPaths recur, so a refused round has a `doc-develop-sync-semantic` begin and no terminal (17 conflict rounds, only 4 resolved and 2 refusal events recorded this window), making it indistinguishable from a round still in flight.

本轮读数（syncHealth.semanticConflict）= `17`，采于 2026-12-30T15:59:53Z，由 meta-driver 机械采集。
⚠️ 机制词 `refuseTakeDevelop` 命中【已完成】任务：gap-cross-project-dogfood-quay-self-usage-c2-rk5czv.md[done]、gap-meta-call-author-develop-take-develop-30.md[done]、gap-meta-collectsynchealth-2.md[done]、gap-meta-doc-develop-sync-semantic-take-develop-failed.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

**为什么前四个 done 没解决它（本任务立案前的归因，⛔ 不是又造一个并行机制）**：c2-rk5czv 立的是【写侧消抖】（一次阻塞 = 一条事件），collectsynchealth-2 立的是【读侧持续态】（`ongoingTakeDevelopRefusal` 全载体扫），take-develop-failed 立的是【终局解的另一个终止态入桶】——三者各自都对，但**没有人把「每条 begin 必须有 terminal」当成载体层面的不变量**。消抖实现（`refuseTakeDevelop` 的提前 `return`）把【重复的阻塞记录】与【本轮终局】当成同一件事吞掉，于是每轮进入的结局仍然无处可查。本次就地修它，⛔ 不新增机制。

## Acceptance Criteria
- [x] `node --test --test-reporter=tap plugin/test/driver-filters.test.mjs > /tmp/df-round-terminal.tap; s=$?; test $s -eq 0 && grep -qE "^ok [0-9]+ - every semantic round records a terminal" /tmp/df-round-terminal.tap` ⇒ The driver-filters suite is green and contains a passing case that drives two consecutive same-cause take-develop refusals and asserts each `doc-develop-sync-semantic` begin is followed by a terminal event before the next begin (the debounce suppresses only the repeated blocker record, never the round's terminal).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
判据实跑（worktree `gap-meta-refusetakedevelop`，commit `d5519087b`）：
- 正控：`node --test --test-reporter=tap plugin/test/driver-filters.test.mjs` ⇒ exit 0，`# pass 117 # fail 0`，TAP `ok 97 - every semantic round records a terminal even when the refusal is debounced`；AC 里的整条命令 ⇒ exit 0。
- 取假臂 A（恢复缺陷：消抖分支直接 `return`）⇒ `not ok 97`，`# pass 116 # fail 1`（判据确实对着实现取假，⛔ 不是恒真）。
- 取假臂 B（把新终局事件名换成 `…-resolved`）⇒ `not ok 97`，`# pass 116 # fail 1`（消抖下一轮自毁、阻塞记录变 2 条 ⇒ 被检出）。
- 双臂实跑后已还原，正控复跑仍绿。
- scoped 门（merge develop 之后重跑）：`bash scripts/test.sh --for-task gap-meta-refusetakedevelop --allow-thin` ⇒ exit 0（117/117）。

修法：被消抖的那一轮写独立命名的 `doc-develop-sync-semantic-take-develop-refused-debounced`（带 reason / offendingPaths / discardedCount / `debouncedAgainstTs` 指向它重复的那条阻塞记录），阻塞记录仍只有一条 ⇒ 洪水不回归、终局不缺席。⛔ 不复用 `…-resolved`：`isSyncClearedEvent` 认它为「阻塞已清除」，借用会让消抖自毁；⛔ 也不复用 `…-take-develop-refused`（那正是逐 tick 重发）。

## Handoff — 与同窗口的姊妹任务 gap-meta-semantic-round-terminal-invariant（⛔ 不重叠，勿重复实现）
- 本任务只修该任务的【成因一】（消抖吞掉本轮终局），成因二（`semanticSyncDocToDevelop` 靠「每条 return 前记得写一行」保证终局、throw 路径会留裸 begin）与「判据级配对谓词 + 反臂」仍归姊妹任务。
- ⚠️ 姊妹任务所承载的 goal 判据 `goals/AC-1115-…md` 的 `criterion` 里，终局集合 `T` 硬编码了**五个**事件名；本次新增的第六个终局名 `doc-develop-sync-semantic-take-develop-refused-debounced` **必须加进那个 T**，否则该判据会把被消抖的轮次读成「没有终局」（begin +1、terminal +0 ⇒ UNMET）。该文件的 Touches 两边都没列 ⇒ 落地姊妹任务时必须一并处理，⛔ 不是本任务可以顺手改的（会与姊妹任务写同一行）。

## Dark axis（ADR-007）
- 该轴仍暗,理由:本次改动是 driver-filters.ts 内一个事件落痕分支（+36/−4 行，零新增 import、零模块依赖变动），不产生可归因的 L_D/L_G 增量；读数在改动前后同形，故按 ADR-007 记为仍暗而非伪造一个读数。

## Touches
- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `tasks/gap-meta-refusetakedevelop.md`