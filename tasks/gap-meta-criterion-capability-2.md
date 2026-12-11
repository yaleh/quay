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

## 结论
已有机制在管、但它漏了一条轴。`packages/quay/src/core/criterion-capability.ts` 的 `judgeCriterionCapability` 判的是「这条判据是不是【读数】」；`quay task check <T>` **是**一条读数，只是它的读数对象随 T 的当前 status 换：`packages/quay-native/src/store.ts::check()` 在 `todo` 上跑 author->ready（**形状**门），只有在 `ready` 上才跑 execute->done（交付门）。于是「todo 任务形式合规 ⇒ exit 0」能给一条 goal 判据发通行证。

修法 = 在**同一个判定器**上加第 4 条轴 `status-dependent-task-check`（⛔ 不新建并行机制、⛔ 不改任何 goal 记录）：识别本仓库 CLI 自己的 `task check` 子命令，按该命令自己的 `--root`（缺省 = 判据 cwd）读 `tasks/<T>.md` 的 `status:` —— 非 `done` ⇒ `not-evaluated` + 独立稳定码 `criterion-status-dependent-gate`；读不到（非文件 provider / 文件缺失 / 无 status 键）⇒ 同样 not-evaluated（硬规则 3b，⛔ 不把「读不懂」伪装成「合格」）。

证据（2026-12-11，任务 worktree）：AC 探针逐字实跑 ⇒ `{"capability":"not-evaluated","code":"criterion-status-dependent-gate"}`（exit 0）；**取假半边**在新增单测里（同一判据、目标 `status: done` ⇒ `read-only`；12 条单测全绿），所以这条轴不是「凡 `task check` 一律拒绝」。
⚠️ 落地后本仓库真 goals 树里 10 条 `… quay.ts task check <id> --json --root /data/home/yale/work/quay` 判据（AC-957…AC-966）会在其任务 done 之前判 not-evaluated —— 这正是本任务要的结果（它们曾在其任务仍 todo/ready 时 achieved）。
⚠️ 观测（⛔ 非本任务范围，未改）：`packages/quay/test/goal-store.test.mjs` 的「本仓库真 goals 树零误报」在 develop 上**已然红**（3 条 in-flight 判据点名了尚未落地的 `plugin/test/*.test.mjs` 载体），本改动使其再多一条 status 轴命中；该文件的失败签名（file + 测试名）与 baseline 相同，交 fan-in 的既存红 A/B 判。
⚠️ 同族未改点（硬规则 5b）：`plugin/scripts/goal-driver.ts` 的 `not-reproduced` 回退正则只认 `criterion-capability-unevaluable|criterion-side-effect`，新码在【本进程复判没复现】那一支会落 null（丢归因，⛔ 不造成假通过）。生产现状下该支不可达（这批判据都带显式 `--root`，store 与本进程复判读同一棵树）；为避免扩大 Touches 未纳入本 diff。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {judgeCriterionCapability} from './packages/quay/src/core/criterion-capability.ts';const root=fs.mkdtempSync(path.join(os.tmpdir(),'cc-'));fs.mkdirSync(path.join(root,'tasks'));fs.writeFileSync(path.join(root,'tasks','probe-task.md'),'---\nid: probe-task\ntitle: probe\nstatus: todo\n---\n');const j=judgeCriterionCapability('quay task check probe-task --json',{root});if(j.capability!=='not-evaluated'){console.error('task-check pass on a non-done task is still certifiable: '+JSON.stringify(j));process.exit(1)}console.log(JSON.stringify({capability:j.capability,code:j.code}))"` ⇒ A criterion that invokes `quay task check <T>` while `tasks/<T>.md` is not `status: done` is judged not-evaluated (distinct code), so it can never license an `active→achieved` flip before the deliverable lands.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 dark-axis
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 files=670 edges=1960（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json`，exit 0，2026-12-11 任务 worktree 实跑）

## Touches
- `packages/quay/src/core/criterion-capability.ts`
- `packages/quay/test/criterion-capability.test.mjs`
- `tasks/gap-meta-criterion-capability-2.md`