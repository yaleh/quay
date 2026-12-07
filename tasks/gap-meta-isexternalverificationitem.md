---
id: gap-meta-isexternalverificationitem
title: （待外部）后跟句末句号被判「未标注」⇒ 环立案的修复任务永不可晋升，3 天 11 次 needs-human 循环
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`isExternalVerificationItem` 用 `/（待外部）\s*$/` 判定，`… verdict=pass（待外部）。` 被读成未标注 ⇒ `judgeUnsatisfiableUnannotatedAc` 命中 ⇒ `ready-pool-check` 拒绝 todo→ready ⇒ `tasks/gap-ac349-forwarding-clause-survived-shim-deletion.md` 永久停在 todo，promotion 反复翻 needs-human。

本轮读数（divergences.AC-952.reason）= `"acceptance failed (exit 1) — goal-filed work never became dispatchable: [\"gap-ac349-forwarding-clause-survived-shim-deletion\"]"`，采于 2026-12-07T05:07:05Z，由 meta-driver 机械采集。
⚠️ 机制词 `isExternalVerificationItem` 命中【已完成】任务：gap-ac194-empty-reflog-action-from-message-less-update-ref.md[done]、gap-e2e-verify-pushes-dev-host-profile-model-to-target-host.md[done]、gap-executor-unsatisfiable-ac-unannotated-burns-rounds.md[done]、gap-git-graph-pagination-ac2-oracle-races-live-refs.md[done]、gap-instrument-decay-explained-absence-declarations.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e 'import { judgeUnsatisfiableUnannotatedAc } from "./plugin/scripts/ready-pool-check.ts";
const mk = (ac) => "## Proposal\n\n提案正文足够长以让形状识别把它当作 proposal 段并按 AC/DoD 读取。\n\n## AC\n\n" + ac + "\n\n## DoD\n\n- [ ] 把读数逐条核对并粘贴输出，长度足够长以免被判空段。\n";
const a = judgeUnsatisfiableUnannotatedAc(mk("- [ ] (g) 合入 develop 之后 goal-driver 下一轮把 AC-349 记为 pass（待外部）。"));
const b = judgeUnsatisfiableUnannotatedAc(mk("- [ ] (g) 合入 develop 之后 goal-driver 下一轮把 AC-349 记为 pass（待外部）以便复核。"));
if (a.hits.length !== 0) { console.error("annotated （待外部）。 still judged unannotated: " + JSON.stringify(a.hits)); process.exit(1); }
if (b.hits.length === 0) { console.error("negative control: annotation followed by real text must still be judged unannotated"); process.exit(1); }
console.log(JSON.stringify({ annotatedHits: a.hits.length, trailingHits: b.hits.length }));'` ⇒ 末尾为 `（待外部）。` 的未勾项被判为已标注（hits 为空），而 `（待外部）` 后跟正文的负臂仍判为未标注（hits 非空），exit 0；再把 AC-349 那条真实判词喂进去应 hits 为空。**Evidence:** 本分支实跑 exit 0，输出 `{"annotatedHits":0,"trailingHits":1}`；真实 AC-349 判词喂入 `judgeUnsatisfiableUnannotatedAc` ⇒ `{"evaluated":true,"status":"clean","hits":[]}`；负控（把正则改回 `/（待外部）\s*$/`）⇒ 该命令 exit 1，新单测红。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）。**Evidence:** 负控：临时还原旧正则 ⇒ AC 命令 exit 1（`annotated （待外部）。 still judged unannotated: ["(g) 合入 develop 之后 goal-driver 下一轮把 AC-349 记为 pass（待外部）。"]`）且 `plugin/test/ready-pool-check-s03.test.mjs` 新用例 `✖`；恢复后该文件 9/9 绿。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制。**Evidence:** 只改单一来源 `isExternalVerificationItem`（`plugin/scripts/ready-pool-check.ts`）；`slot-refill.ts` 的 `isOuterVerificationItem` 与 `fan-in-ac-completion-gate.ts` 用的 `isLandedCodeComplete` 都复用该谓词，`grep` 确认 `/（待外部）\s*$/` 全仓仅此一处。

## ADR-007 dark-axis record
- 该轴仍暗,理由:本任务只加宽一个既有判定谓词的正则（无新增/删除 import 依赖边、无新抽象层），L_D/L_G 的结构量在本改动面上没有可归因的增量读数。

## Touches
- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-check-s03.test.mjs`
- `tasks/gap-meta-isexternalverificationitem.md`