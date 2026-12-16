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

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import { buildWorkerPrompt, buildContinueWorkerPrompt } from './plugin/scripts/worker-driver.ts'; const root=process.cwd(); const p={create:buildWorkerPrompt('gap-meta-report-layout',root),continue:buildContinueWorkerPrompt('gap-meta-report-layout',root,{})}; const bad=Object.entries(p).filter(([,t])=>!/run_in_background|Monitor/.test(t)).map(([k])=>k); if(bad.length){console.error('worker prompt(s) '+bad.join(',')+' still tell the worker nothing about awaiting a long-running command => it will chain sleep+tail, which the harness blocks');process.exit(1)} console.log(JSON.stringify({guided:Object.keys(p)}))"` ⇒ Both the create and the continue worker prompt instruct the worker to await a long-running command asynchronously (run_in_background) or via Monitor instead of chaining `sleep N; tail`; the criterion is red today and green once that guidance is in the prompt output.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-driver.test.mjs`
- `tasks/gap-meta-verifyloopnote.md`