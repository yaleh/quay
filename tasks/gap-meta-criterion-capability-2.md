---
id: gap-meta-criterion-capability-2
title: goal 判据不得把「todo 任务的上门通过」当成落地证据：`quay task check <T>` 是状态相关的
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`quay task check <T>` exits 0 on a well-formed `todo` task because that gate judges the author→ready shape, not delivery; a goal criterion ending in it can therefore pass and permanently flip an AC `achieved` before the deliverable lands (AC-959 did exactly this, then reddened when the task was promoted).

本轮读数（divergences.AC-959.verdict）= `"fail"`，采于 2026-12-11T00:31:46Z，由 meta-driver 机械采集。
⚠️ 机制词 `criterion-capability` 命中【已完成】任务：gap-ac174-criterion-address-retired-goal-store-shim.md[done]、gap-ac188-criterion-exec-paths-dead-and-carriers-frozen.md[done]、gap-ac925-admission-dispatch-criterion-test.md[done]、gap-criterion-side-effect-unguarded-at-write-and-execution-surface.md[done]、gap-goal-branch-preview-trial-surface-declarable.md[done]、gap-meta-criterion-capability.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {judgeCriterionCapability} from './packages/quay/src/core/criterion-capability.ts';const root=fs.mkdtempSync(path.join(os.tmpdir(),'cc-'));fs.mkdirSync(path.join(root,'tasks'));fs.writeFileSync(path.join(root,'tasks','probe-task.md'),'---\nid: probe-task\ntitle: probe\nstatus: todo\n---\n');const j=judgeCriterionCapability('quay task check probe-task --json',{root});if(j.capability!=='not-evaluated'){console.error('task-check pass on a non-done task is still certifiable: '+JSON.stringify(j));process.exit(1)}console.log(JSON.stringify({capability:j.capability,code:j.code}))"` ⇒ A criterion that invokes `quay task check <T>` while `tasks/<T>.md` is not `status: done` is judged not-evaluated (distinct code), so it can never license an `active→achieved` flip before the deliverable lands.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/criterion-capability.ts`
- `packages/quay/test/criterion-capability.test.mjs`
- `tasks/gap-meta-criterion-capability-2.md`