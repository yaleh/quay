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

## AC（draft）
- [ ] `node --experimental-strip-types --test plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs` ⇒ signal/crash 终态载体（finishedAt 非空）不再被读成 dimension-missing：collectInertCheckers 返回 evaluated:true（带已累积的名字）或 evaluated:false 且 cause 明确指向 aborted/crashed；同时干净 green 终态仍返回 evaluated:true（负控制，防止把维度改成恒缺席）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/full-suite-runner.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs`
- `tasks/gap-meta-writesuitestate.md`