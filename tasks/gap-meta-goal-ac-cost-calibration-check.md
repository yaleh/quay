---
id: gap-meta-goal-ac-cost-calibration-check
title: AC-990 declares no record timeoutMs although its criterion runs a whole
  test file, so the store-wide calibration invariant (AC-1087) is permanently
  red on one unowned field
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1087
---
## Finding
AC-1087 (achieved, GOAL-920) is red only because AC-990 was killed at the 60000ms gate default and declares no timeoutMs; its escalated handler (draft GOAL-928) rules on a different question, so 5 rounds of recommendation produced nothing and the offending record has no owner.

本轮读数（criteria[34].reason）= `"acceptance failed (exit 1) — … [truncated, 1130 chars of stdout omitted] ared-kill\", \"file\": \"AC-990-goal-920-的报告载体必须由-机制-周期产出-tracked-probe-规格与质量驱动例程表真正指向-repor.md\", \"message\": \"AC-990 was killed at the gate bound (not-evaluated (spawn): acceptance failed (exit null, signal SIGTERM) — ✖ plugin/) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:ledger-rebuild\", \"ledgerBytesScanned\": 332249610, \"carrierUpdatedAt\": \"2027-01-01T12:18:30.434Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }"`，采于 2027-01-01T12:28:57Z，由 meta-driver 机械采集。
⚠️ 机制词 `goal-ac-cost-calibration-check` 命中【已完成】任务：gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound.md[done]、gap-ac1087-carrier-derivation-version-invalidation.md[done]、gap-ac1087-goal-ac-cost-calibration-store-wide.md[done]、gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted.md[done]、gap-meta-applygoaleventtocalibration.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const fs=require("fs");let j;try{j=JSON.parse(s)}catch(e){console.error("NOT-EVALUATED: calibration checker printed no parseable JSON");process.exit(3)}const v=(j.violations||[]).filter(x=>x&&String(x.file||"").startsWith("AC-990-"));if(v.length){console.error("AC-990 is still a calibration violation: "+JSON.stringify(v.map(x=>x.message)));process.exit(1)}const f=fs.readdirSync("goals").find(n=>/^AC-990-.*[.]md$/.test(n));if(!f){console.error("NOT-EVALUATED: AC-990 record absent from goals/");process.exit(3)}if(!/^timeoutMs:[ \t]*[0-9]+/m.test(fs.readFileSync("goals/"+f,"utf8"))){console.error("AC-990 declares no timeoutMs, so its bound-kill is still recorded as a verdict");process.exit(1)}console.log("AC-990 declares a timeoutMs and is no longer a calibration violation")})'` ⇒ Exit 0 means AC-990's record now declares a timeoutMs under which its own criterion actually completes (no `undeclared-kill` and no `over-60` arm names AC-990), so the store-wide invariant AC-1087 is no longer refuted by a field nobody owned.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-990-goal-920-的报告载体必须由-机制-周期产出-tracked-probe-规格与质量驱动例程表真正指向-repor.md`
- `tasks/gap-meta-goal-ac-cost-calibration-check.md`