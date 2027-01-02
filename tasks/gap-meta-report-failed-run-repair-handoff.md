---
id: gap-meta-report-failed-run-repair-handoff
title: The failed-run repair handoff must not serve a projection it can no
  longer re-derive
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`collectReportRepairReading` serves `.quay/reports/report-repair-reading.json` verbatim, and that projection was emitted under codec `compact/v3`; it now reports `repair-not-ready`/`land-repair-revision` for owner revision c23ca3a9, which is already an ancestor of both `develop` and `author` while this tree ships `compact/v7` — so the instruction it hands a human provably cannot change the reading, which the handoff's own `repair-not-ready` note says to check for before landing.

本轮读数（reportRepair.shippedCodecVersion）= `"quay-domain-history-task-codec/compact/v3"`，采于 2027-01-02T14:43:14Z，由 meta-driver 机械采集。
⚠️ 机制词 `report-failed-run-repair-handoff` 命中【已完成】任务：gap-meta-evaluatereportrepairlink.md[done]、gap-meta-readreportrepairreading.md[done]、gap-report-failed-run-obligation-repair-handoff.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node -e 'const fs=require("fs");const P=".quay/reports/report-repair-reading.json";let d=null;try{d=JSON.parse(fs.readFileSync(P,"utf8"))}catch(e){}const m=fs.readFileSync("packages/quay/src/semantic/domain-history/compact-answer.ts","utf8").match(/COMPACT_CODEC_VERSION\s*=\s*"(quay-[^"]+)"/);if(!m){console.error("NOT-EVALUATED: shipped codec constant unreadable");process.exit(3)}const src=m[1];if(d&&d.reading&&d.reading.shippedCodecVersion!==src){console.error("STALE projection served: declares "+d.reading.shippedCodecVersion+", tree ships "+src);process.exit(1)}console.log("fresh: "+src)'` ⇒ A consumer is either served a projection re-derived against the codec this tree actually ships, or is refused with an explicit not-evaluated cause; it is never served `land-repair-revision` for a revision already in the tree. (Criterion verified failing today with exit 1 — served v3 / tree ships v7 — and verified to pass on a matching projection.)

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `scripts/analysis/report-failed-run-repair-handoff.mjs`
- `plugin/scripts/meta-driver.ts`
- `tasks/gap-meta-report-failed-run-repair-handoff.md`