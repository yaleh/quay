---
id: gap-meta-verifyloopnote
title: Worker dispatch prompt gives no way to await a long-running command, so
  workers chain `sleep N; tail` and the harness blocks them
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`actionRecordFailures.state` is `crossed` and the largest same-family cluster of signatures is the harness rejecting `sleep N` followed by `tail`/`wc -l` polling across many independent sessions (12, 10, 6, 5, 5, 4, 3 sessions in distinct variants such as /tmp/scoped-gate.log, /tmp/acmeas/scoped-gate.log, /tmp/lro-scoped-gate.log) — each session falls back locally, burns a turn, and nobody owns the pattern; the project-controlled surface that induces it is the worker prompt, whose ITERATIVE VERIFY note names the verify-run command but says nothing about how to await it.

本轮读数（actionRecordFailures.state）= `"crossed"`，采于 2026-12-16T16:46:24Z，由 meta-driver 机械采集。
涉及机制关键词：`verifyLoopNote`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import { buildWorkerPrompt, buildContinueWorkerPrompt } from './plugin/scripts/worker-driver.ts'; const root=process.cwd(); const p={create:buildWorkerPrompt('gap-meta-report-layout',root),continue:buildContinueWorkerPrompt('gap-meta-report-layout',root,{})}; const bad=Object.entries(p).filter(([,t])=>!/run_in_background|Monitor/.test(t)).map(([k])=>k); if(bad.length){console.error('worker prompt(s) '+bad.join(',')+' still tell the worker nothing about awaiting a long-running command => it will chain sleep+tail, which the harness blocks');process.exit(1)} console.log(JSON.stringify({guided:Object.keys(p)}))"` ⇒ Both the create and the continue worker prompt instruct the worker to await a long-running command asynchronously (run_in_background) or via Monitor instead of chaining `sleep N; tail`; the criterion is red today and green once that guidance is in the prompt output.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC：在 worktree `/home/yale/work/quay-worktrees/gap-meta-verifyloopnote`（实现提交 `aa6535b74`）逐字跑上面那条命令 ⇒ stdout `{"guided":["create","continue"]}`、exit 0。能取假：同一命令在实现前跑出 `worker prompt(s) create,continue still tell the worker nothing …` 且 exit 1（本轮实测两次读数）。
- DoD①（判据能取假）常驻化：`plugin/test/worker-driver.test.mjs` 新增测试 `gap-meta-verifyloopnote — …` —— 正臂断言两条 prompt 都含等待子句与 AC 同形谓词；负控制臂把该子句整段剥掉后同一谓词必须判假。
- DoD②（修已有机制，不新建并行机制）：改的是 `verifyLoopNote`（create/continue 两条 prompt 共用的验证入口子句，`plugin/scripts/worker-driver.ts:3672`）与 compact packet 渲染里的同一句（同文件 `:4704`，硬规则 5b 兄弟实例）；新增的只是同文件私有 helper `longRunningAwaitNote()`，⛔ 无新开关、无第二条派发机制。为留在 `gap-worker-prompt-note-family-slimming` 的合并字符阈内（实测归一化 9058 ≤ 9102），同步压缩了 `darkAxisRecordNote` / `acCheckNote` 的冗余措辞，其被逐字 pin 的针（`该轴仍暗,理由:` / `L_D` / `L_G` / `- L_G archguard: cycles=0` / `LINE START` / `task_write` / `do NOT hand-edit`）全部保留，既有测试 173 项全绿。
- L_G：该轴仍暗,理由:纯 prompt 文本改动加一个同文件私有 helper,无新模块与导入边,不改变依赖结构与分层

## Touches
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-driver.test.mjs`
- `tasks/gap-meta-verifyloopnote.md`