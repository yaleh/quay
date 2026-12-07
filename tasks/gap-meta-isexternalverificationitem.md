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
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e 'import { judgeUnsatisfiableUnannotatedAc } from "./plugin/scripts/ready-pool-check.ts";
const mk = (ac) => "## Proposal\n\n提案正文足够长以让形状识别把它当作 proposal 段并按 AC/DoD 读取。\n\n## AC\n\n" + ac + "\n\n## DoD\n\n- [ ] 把读数逐条核对并粘贴输出，长度足够长以免被判空段。\n";
const a = judgeUnsatisfiableUnannotatedAc(mk("- [ ] (g) 合入 develop 之后 goal-driver 下一轮把 AC-349 记为 pass（待外部）。"));
const b = judgeUnsatisfiableUnannotatedAc(mk("- [ ] (g) 合入 develop 之后 goal-driver 下一轮把 AC-349 记为 pass（待外部）以便复核。"));
if (a.hits.length !== 0) { console.error("annotated （待外部）。 still judged unannotated: " + JSON.stringify(a.hits)); process.exit(1); }
if (b.hits.length === 0) { console.error("negative control: annotation followed by real text must still be judged unannotated"); process.exit(1); }
console.log(JSON.stringify({ annotatedHits: a.hits.length, trailingHits: b.hits.length }));'` ⇒ 末尾为 `（待外部）。` 的未勾项被判为已标注（hits 为空），而 `（待外部）` 后跟正文的负臂仍判为未标注（hits 非空），exit 0；再把 AC-349 那条真实判词喂进去应 hits 为空。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-check-s03.test.mjs`
- `tasks/gap-meta-isexternalverificationitem.md`