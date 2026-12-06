---
id: gap-meta-writesuitestate
title: suite 终态写者 onSignal/writeCrashTerminal 省略 notEvaluatedCheckers ⇒
  中止轮的惰性守卫维度被读成 dimension-missing
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
full-suite-runner 的 onSignal 与 writeCrashTerminal 写出的终态载体（finishedAt 非空）不带 notEvaluatedCheckers，而 green/red 终态分支恒写该字段（'ALWAYS present on a terminal state'）⇒ 中止/崩溃轮的惰性守卫维度被 meta-driver 读成 dimension-missing（本轮 inertCheckers.cause），'没测到' 与 '写者丢了' 再次同形；gap-not-evaluated-checkers-never-persisted 只覆盖了正常终态分支，这是硬规则 5b 的同族另一半（本轮载体 keys 与 onSignal 的 {state,reason,...base,finishedAt,durationMs} 完全一致，含 systemdRun 但不含该字段）。

本轮读数（inertCheckers.cause）= `"dimension-missing"`，采于 2026-12-04T19:05:42Z，由 meta-driver 机械采集。
⚠️ 机制词 `writeSuiteState` 命中【已完成】任务：gap-suite-blocking-red-window-unattributable.md[done]、gap-suite-help-contract-mtime-race.md[done]、gap-suite-state-split-across-worktree-and-gate.md[done]、gap-writestate-atomicity-split.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## 实现（落地记录）
结论 = 「已有机制（同一个终态载体 + collectInertCheckers 三态读数）在管，只是写者少了这一维」⇒ 修那条既有写者路径，⛔ 未新建载体/字段族：
- `full-suite-runner.ts` onSignal / writeCrashTerminal：把**已累积**的 `notEvaluatedCheckers` 一起写进中止/崩溃终态（`length > 0` 才写 —— ⛔ 不写 `[]`，空数组是「测得零」的**声明**，中止轮没有这个声明）。没累积到任何守卫时字段保持缺席，由读者按 `suite-aborted` 归因。
- `notEvaluatedCheckers` 的声明上移到 `writeCrashTerminal` 之前：崩溃处理器在 bootstrap 期也可能被调用，TDZ 读会让**处理器本身**抛错 ⇒ state=running 永久留盘（正是该处理器要消灭的缺陷）。
- `meta-driver.ts` collectInertCheckers：注释补上读者半边契约（无逻辑改动，`suite-aborted` 分支由兄弟任务 gap-meta-abortdetected 落地）。
- 判据 `plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs`：5/5 绿；取假验证 = 删掉写者的两处条件写 ⇒ 2 条红；删掉读者的 `suite-aborted` 分支 ⇒ 1 条红。

## AC（draft）
- [x] `node --experimental-strip-types --test plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs` ⇒ signal/crash 终态载体（finishedAt 非空）不再被读成 dimension-missing：collectInertCheckers 返回 evaluated:true（带已累积的名字）或 evaluated:false 且 cause 明确指向 aborted/crashed；同时干净 green 终态仍返回 evaluated:true（负控制，防止把维度改成恒缺席）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/full-suite-runner.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs`
- `tasks/gap-meta-writesuitestate.md`

## ADR-007 暗轴记录
该轴仍暗,理由:本任务只改 plugin/scripts 内一个既有写者路径与读数注释（不加模块、不改依赖方向或分层），packages/ 的 L_D/L_G 无新增架构读数可采。

## Blocker

**2026-12-06T18:41:01.300Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-meta-writesuitestate/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-meta-writesuitestate"
PASS: 1 delta task file(s) + neighbours (1 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
test-impl-census: checked 1085 test files · clean 1085 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
test-isolation-check — 1085 glob file(s), 19 current violation(s) [fixed-path-write=10 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
  packages/quay-native/test/gate-checked-state.test.mjs:fixed-path-write  (line 26) const tasksDir = path.join(__dirname, ".tmp-gate-checked-state-test");
PASS: all 19 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 41 write-verb call(s) across 1 executed input(s), 0 inside the tree — delta against develop (1 of 4 delta path(s) judged; unchanged test files are NOT judged by --changed)
- run_id：wk-prod-anchor
- session_id：a1d42cb2-1311-4752-a16d-8b9f17d9a99c
