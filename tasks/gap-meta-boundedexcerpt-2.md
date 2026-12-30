---
id: gap-meta-boundedexcerpt-2
title: stdout 只留尾部摘录会丢掉多臂判据自己写在中段的 FAIL 臂名 ⇒ reason 每轮只知道「1 fail」而不知是哪个臂
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1101
---
## Finding
withFailureOutput 对 stdout 用 ends="tail"（只保留末尾摘要），而多臂判据把逐臂 PASS/FAIL 行放在中段、汇总行放在尾部 ⇒ 失败臂名结构性不可见，AC-1101 已连续 3 轮因此在 reason 里无法点名失败臂（本轮 reason 标出 1541 字符被丢弃，存活尾部只有 NEGATIVE/ANTIROLLBACK 与汇总）。stderr 那一半早已按 both-ends 修过（gap-meta-boundedexcerpt），stdout 这一半是同源兄弟实例。

本轮读数（divergences.AC-1101.reason）= `"acceptance failed (exit 1) — … [truncated, 1541 chars of stdout omitted] apse, malformed JSON, cursor binding); cursor outcomes ok/cross-scope/foreign-report/foreign-analysis/foreign-query/malformed PASS ANTIROLLBACK legacy claims default/schema/snapshot/latest unchanged; the 3 contract module(s) present among 12 domain module(s) with 54 import declaration(s), none reaching the report service, the model host or the plugin layer domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)"`，采于 2026-12-30T11:27:54Z，由 meta-driver 机械采集。
⚠️ 机制词 `boundedExcerpt` 命中【已完成】任务：gap-meta-boundedexcerpt.md[done]、gap-meta-finalizeorphandispatch.md[done]、gap-meta-touches-overbroad.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --input-type=module -e 'const {withFailureOutput}=await import("./packages/quay/src/core/acceptance-runner.ts");const pad="detail-".repeat(20);const lines=["domain-history contract --check"];for(const a of ["IMPORT","SURFACE","FIXTURE","REFUTATION"])lines.push("PASS          "+a+" "+pad);lines.push("FAIL          DOCS DOC-ARM-TOKEN "+pad);for(const a of ["CAPABILITIES","NEGATIVE","ANTIROLLBACK"])lines.push("PASS          "+a+" "+pad+pad);lines.push("","domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)");const r=withFailureOutput("acceptance failed (exit 1)",{stdout:lines.join(String.fromCharCode(10)),stderr:""});if(!r.includes("DOC-ARM-TOKEN")){console.error("the FAIL arm line was dropped by the excerpt: "+r);process.exit(1)}if(r.length>500){console.error("reason exceeds 500 chars: "+r.length);process.exit(1)}console.log("FAIL arm name survives the excerpt: "+r.length+" chars")'` ⇒ 一条位于长 stdout 中段的带标签 FAIL 行在折叠后仍出现在 reason 里，且 reason 仍 ≤ FAILURE_REASON_MAX_CHARS、仍带可见的截断标记（今天该命令 exit 1：臂名被丢弃；修好后 exit 0）

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/test/acceptance.test.mjs`
- `tasks/gap-meta-boundedexcerpt-2.md`