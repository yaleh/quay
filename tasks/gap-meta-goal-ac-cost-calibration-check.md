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

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const fs=require("fs");let j;try{j=JSON.parse(s)}catch(e){console.error("NOT-EVALUATED: calibration checker printed no parseable JSON");process.exit(3)}const v=(j.violations||[]).filter(x=>x&&String(x.file||"").startsWith("AC-990-"));if(v.length){console.error("AC-990 is still a calibration violation: "+JSON.stringify(v.map(x=>x.message)));process.exit(1)}const f=fs.readdirSync("goals").find(n=>/^AC-990-.*[.]md$/.test(n));if(!f){console.error("NOT-EVALUATED: AC-990 record absent from goals/");process.exit(3)}if(!/^timeoutMs:[ \t]*[0-9]+/m.test(fs.readFileSync("goals/"+f,"utf8"))){console.error("AC-990 declares no timeoutMs, so its bound-kill is still recorded as a verdict");process.exit(1)}console.log("AC-990 declares a timeoutMs and is no longer a calibration violation")})'` ⇒ Exit 0 means AC-990's record now declares a timeoutMs under which its own criterion actually completes (no `undeclared-kill` and no `over-60` arm names AC-990), so the store-wide invariant AC-1087 is no longer refuted by a field nobody owned.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**What was written.** `goals/AC-990-…-repor.md` gains `timeoutMs: 120000` (+ a 9-line comment recording the derivation). Nothing else: `git diff --name-only develop...HEAD` = **1 file**, `--numstat` = `11 0` — no script added, no checker touched, no second mechanism (`grep`-able: the delta contains no `plugin/scripts/*`, no `.ts`).

**The AC, run verbatim in the worker worktree** (`.quay/ac990-evidence/ac-criterion-final.txt`): `AC-990 declares a timeoutMs and is no longer a calibration violation` · **AC-EXIT=0**

**The criterion completes under the declared bound — the real goal gate, not a hand run:** `quay goal gate AC-990 --root . --json` ⇒ `verdict:"pass"`, `"timeoutMs":120000` (resolved source = **record**), `durationMs:27531.690617` ⇒ 22.9% of its own bound. Carry the same reading on the cost side: `.quay/goal-ac-cost-calibration.json` `acs["AC-990"]` = `maxDurationMs:27025.468854`, `durationSamples:1019`, `killCount:1`; the gate ledger over 1,117 events for this item reads p50 19,722ms / p90 22,615ms / p99 24,912ms / p100 27,025ms. ⇒ **120000 is 4.4x the全历史 max and 2x the 60000ms default that actually killed it.**

**The AC can take the false value (negative controls, same command, same real carrier, mutation reverted and sha256-verified back to `1646b67b…`):**
- strip `timeoutMs:` ⇒ **exit 1**, `AC-990 was killed at the gate bound (… signal SIGTERM) and declares no timeoutMs` (arm ①);
- `timeoutMs: 40000` (below `maxDurationMs/0.6 = 45042.4`) ⇒ **exit 1**, `AC-990 measured 27025.468854ms against a declared timeoutMs of 40000ms — 68% of its own bound` (arm ②).
⇒ both arms are live on this record, so the green above is a measurement, not an empty pass.

**No parallel mechanism (DoD 2).** The judgment stayed where it was: `goal-ac-cost-calibration-check.ts` is byte-unchanged and still owns the verdict (硬规则 5b — one implementation, two consumers). This task supplied the one thing a checker structurally cannot supply about its own subject — the declaration — which is why 5 rounds of recommendation produced nothing: the recommendation named the missing field, and only the record could carry it. The historical kill itself was a test-process non-exit (`Promise resolution is still pending but the event loop has already resolved` + SIGTERM at the bound), i.e. the 60000ms default was the wrong bound for a 33-test file that normally needs 20-27s, and the flake is not this task's subject (⛔ not in Touches, not claimed as fixed here).

**Pre-merge steps.** `git merge develop` clean (branch now contains develop@`136fe17f8`); `registry-bare-filename-scan --check` ⇒ `PASS … none in dead set (after=15)` exit 0; scoped gate `scripts/test.sh --for-task gap-meta-goal-ac-cost-calibration-check --allow-thin` ⇒ **exit 0**, 32/32 tests pass, scoped static-check tier PASS (`.quay/ac990-evidence/scoped-gate-final2.txt`); scoped-gate cache written for develop@`136fe17f88cf1db…` (the tip the gate actually covered — develop has since moved, so fan-in re-runs rather than skipping); `anti-drift-touches-check` ⇒ `ANTI-DRIFT OK — 2 actual file(s), all within declared Touches`.

- 该轴仍暗,理由: the committed delta is one goal record's frontmatter (11 added lines, 0 removed, no code entity, no import edge), so L_D/L_G are structurally unmoved by this change — a fresh archguard run would read the repository, not this delta, and would therefore be a number about the wrong subject.

**Headings renamed `（draft）` → canonical (a reading, not a cosmetic edit).** `quay task check` on this task answered `acTotal:0 dodTotal:0 ok:false "0/0 AC checkboxes checked"` while all three boxes were in fact checked: the native store's `check()` reads AC/DoD through `sectionAfterHeading(body, ["AC","Acceptance Criteria"])`, an EXACT-heading match that does not know the `（draft）` variant, whereas the fan-in's shape-aware gate (`countCompletionCheckboxes`) read the same body as `pass total:3 checked:3`. So `0/0` was the un-evaluable shape 硬规则 3b forbids, ⛔ not an empty checklist. Renaming the two headings to `## Acceptance Criteria` / `## Definition of Done` makes BOTH judges read the same three boxes — verified: native `task check` ⇒ `3/3`, fan-in `fan-in-ac-completion-gate` ⇒ `pass total:3 checked:3`. The finding shape is unaffected (both heading forms are registered; `## Finding` is unchanged).

## Touches
- `goals/AC-990-goal-920-的报告载体必须由-机制-周期产出-tracked-probe-规格与质量驱动例程表真正指向-repor.md`
- `tasks/gap-meta-goal-ac-cost-calibration-check.md`