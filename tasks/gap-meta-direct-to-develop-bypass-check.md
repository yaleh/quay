---
id: gap-meta-direct-to-develop-bypass-check
title: direct-to-develop-bypass-check must return a definitive verdict instead
  of exit 3 (NOT-EVALUATED) on the production scan
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
This round's inert-checker reading names direct-to-develop-bypass-check: it could not read its own input (exit 3) and judged nothing, so whether a code-surface commit reached develop bypassing fan-in is UNMEASURED this round — an inert guard is a failing instrument, not a green one. All task-store mentions of this checker are closed, so nobody open owns the repair.

本轮读数（inertCheckers.names）= `["direct-to-develop-bypass-check"]`，采于 2026-12-07T10:50:22Z，由 meta-driver 机械采集。
⚠️ 机制词 `direct-to-develop-bypass-check` 命中【已完成】任务：gap-ac140-llm-command-configurable.md[done]、gap-ac169-readme-version-not-in-version-consistency-set.md[done]、gap-ac188-three-long-term-guarantee-goal-acs.md[done]、gap-ac194-bracket-filter-drops-offspine-landing-tip.md[done]、gap-ac194-bypass-check-unclassifiable-window.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --test plugin/test/direct-to-develop-bypass-check.test.mjs >/dev/null 2>&1 && node --no-warnings --experimental-strip-types plugin/scripts/direct-to-develop-bypass-check.ts --root . --baseline develop~100 --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);if(j.evaluated!==true){console.error('NOT-EVALUATED: '+j.reason+' / '+j.reasonSecondary);process.exit(1)}console.log('evaluated:true '+j.reason)})"` ⇒ The checker's own test file passes and its production invocation on develop~100 reports evaluated:true (a definitive pass or a named violation), never exit 3 / NOT-EVALUATED.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence（2026-12-07，worktree `gap-meta-direct-to-develop-bypass-check`，merge develop 后 develop=6a85b891b）

- 生产扫描（AC 的逐字命令）：`evaluated:true no-direct-commits-in-range`，`unclassifiableCommits=0`，`classification 100/100`，exit 0。
  修前同一条命令：`evaluated:false reason=unclassifiable-commits-in-range`，`unclassifiableCommits=4`（`708e1e77` / `1ec4c24d` / `cff6ea8b` / `1927ec02`，均为 `tasks/*.md` 设计内面）。
- 根因（结构，不是 action 词汇表——那是第三/四/五次修的那一层）：那 4 条是 author 分支上的 task-store 提交，经 `3511e03c5`（`Merge branch 'author' into develop`，reflog action=`push`）的**第二父线**进入 develop；`d19a64daf`（`Merge branch 'develop' into author`，first parent 是 author 线）又把 first-parent spine 重新根到 author 线。`rev-list --first-parent P..T` 只走 merge tip 的**首父链** ⇒ 这 4 条在窗内 spine 上却不在任何括注的引入集里 ⇒ 无家可归 ⇒ unclassifiable ⇒ NOT-EVALUATED。
- 修法（修既有机制，⛔ 不新建并行机制——DoD 第二条）：括注引入集改**全 DAG** `rev-list P..T`（仍只把 `spineSet` 成员记入 `refMoveCovered`）。对非 merge tip 两种读法逐字节等价（单亲 tip 的祖先集就是首父链，且 `A..B` 的排除侧本来就是全可达性）⇒ 改动只扩展 merge tip 这一类；真直投仍由 `classifySpineLandingMode` 的 `directSet` 优先判 direct。
- 判据能取假（DoD 第一条）：把引入集退回 `--first-parent` 后——① 新增回归用例「第七次变假 CLI — merge tip 的第二父线也属于该次落地的引入集（全 DAG）」红（`exit 3` / `unclassifiableCommits=2`）；② mutation case ⑦ 臂红（`exit 3`，逐字报错）。恢复修复后两处皆绿；mutation case ⑦ 的真直投负控制（同一 merge-landing 夹具再直投 code-surface）仍 RED(exit 1)。
- scoped gate：`bash scripts/test.sh --for-task gap-meta-direct-to-develop-bypass-check --allow-thin` exit 0（修后代码状态）。

## Dark axis (ADR-007)

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

## Touches
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/test/direct-to-develop-bypass-check.test.mjs`
- `plugin/scripts/checker-mutation-cases/direct-to-develop-bypass-check.sh`
- `tasks/gap-meta-direct-to-develop-bypass-check.md`