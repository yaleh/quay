---
id: gap-meta-criterioncwdfor
title: Make .quay/ carriers resolvable at the goal-criterion judging root, so an
  achieved AC of an active goal is not un-evaluable where the sweep judges it
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-1110 is `achieved` yet fails: 4 of 4 in-scope achieved GOAL-927 ACs (AC-1069, AC-1114, …) read gitignored `.quay/` carriers absent at /data/home/yale/work/quay-worktrees/goal-GOAL-927, and its handler reads `absent` — no mechanism re-judges them there.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":1,"lastRecommendation":"Nothing to dispatch and no new decision to file — the ruling is GOAL-928 and it is already in front of the human; unblocking AC-1020 is that answer, not another task.","recurrenceEvaluated":true},{"id":"AC-1070","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 5489 chars of stdout omitted] ct:stale-product — shipped report failed per-report validation: the product manifest moved since this report was written: recorded 7966659f93e5 ≠ live 4b97ee309854 (first differing module plugin/scripts/driver-runtime.ts: recorded sha256=d8ef2bf49a2f vs live fa204a585c15) read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical bind: RED (7 rejection(s), 0 not-evaluated reason(s))","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-goal-927-2026-12-27-ac-1070-tip","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"The human holding `gap-meta-call-goal-927-2026-12-27-ac-1070-tip` decides regenerate-vs-freeze; until then this AC is correctly red and nothing should be re-filed.","recurrenceEvaluated":true},{"id":"AC-1072","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: AC-1070 is achieved but its own criterion exits 1:","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-deadend-ac-1072-goal-927","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"Do not route it separately; its verdict clears the moment AC-1070's carrier is regenerated or its binding relaxed (carrier `gap-meta-call-deadend-ac-1072-goal-927`, needs-human).","recurrenceEvaluated":true},{"id":"AC-1087","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 695 chars of stdout omitted] : \"AC-1036\", \"arm\": \"undeclared-kill\", \"file\": \"AC-1036-fence-fan-in-by-claim-generation.md\", \"message\": \"AC-1036 was killed at the gate bound (not-evaluated (spawn): acceptance failed (exit null, signal SIGTERM) — ✖ plugin/) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:ledger-rebuild\", \"ledgerBytesScanned\": 333099795, \"carrierUpdatedAt\": \"2027-01-01T16:57:10.444Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":2,"lastRecommendation":"Point the human at `gap-ac1036-cas-classification-precedence-bivalent-arms` (give AC-1036 a declared bound, or scope the whole-store arm to active goals); GOAL-928 is incidental to this AC.","recurrenceEvaluated":true},{"id":"AC-1097","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: the detector failed but did not name AC-1096, so the folded record is still outside the population it judges: [eval]:1 node -e 'const fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const NL=String.fromCharCode(10);let base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-format=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]}).trim())}catch(","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md","landedBlob":"9f0b4530f9be89e13a0e3ca718a1c2e3fc2d3669","branchBlob":"d56c470d059fa2aec35db98c4efecf4c72c51569","landedChangedAtMs":1798497290000,"branchChangedAtMs":1798581659000},"kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}},"repeatCount":3,"lastRecommendation":"Deliberately not re-recommending the landing (third identical round would be the loop); the open item is the adjudication held by `gap-ac1097-criterion-unrunnable-and-premise-expired`.","recurrenceEvaluated":true},{"id":"AC-1108","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — quay-native mcp: serving tasks from /data/home/yale/work/wesep-js/tasks, ADRs from /data/home/yale/work/wesep-js/adr, meta from /data/home/yale/work/wesep-js/meta quay-native mcp: serving tasks from /data/home/yal … [truncated, 636 chars of stderr omitted] … /yale/work/quay/adr, meta from /data/home/yale/work/quay/meta quay-native mcp: serving tasks from /data/home/yale/work/quay/tasks, ADRs from /data/home/yale/work/quay/adr, meta from /data/home/yale/work/quay/meta","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-domain-history-real-project-evaluation","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1110","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 4 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1069 reads .quay/gate-events.jsonl which is absent at … [truncated, 657 chars of stderr omitted] … l which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-927 | AC-1114 reads .quay/goal-round.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-927","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md","landedBlob":"b0700351e9398aea890f2d206afb2772156e67a9","branchBlob":"72e8b9a0c7172e1df265c23c8a1269d2e13eb6bf","landedChangedAtMs":1798578461000,"branchChangedAtMs":1798653025000},"kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1111","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: no non-superseded AC declares supersedes on an achieved AC","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md","landedBlob":"ece2ae9287a414545849fc9e0f7a6032fa96fc80","branchBlob":"f06d6c493f86eb82e1675ada1bedbbef2c888717","landedChangedAtMs":1798802895000,"branchChangedAtMs":1798805235000},"kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1113","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 GOAL-932 exit-condition AC(s) are not judgeable: AC-1109 still draft","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-goal932-exit-closure-meter-for-range-blind-criterion","status":"todo","blockingDeps":["gap-domain-history-real-project-evaluation","gap-domain-history-release-standalone-verification"]}},"repeatCount":1,"lastRecommendation":"Nothing to file — landing those two prerequisites is what moves AC-1113; the dependency list is the answer to why it is not moving.","recurrenceEvaluated":true},{"id":"AC-1121","status":"active","verdict":"pass","reason":"acceptance passed (exit 0)","kind":"pass-but-unflipped","handler":{"kind":"goal","state":"healthy"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7805953227038889,\"ciHigh\":-0.16170016609532545,\"pointEstimate\":-0.46255246158035734}","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":7,"lastRecommendation":"No new decision (GOAL-922 already holds it — a second draft is the measured 43-round defect) and no autoDrive: the only executor is the human ruling accept-not-achieved vs re-scope.","recurrenceEvaluated":true},{"id":"AC-971","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — main-metric carrier is 63.3h old (>24h): re-measure with plugin/scripts/throughput-ab.ts","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac971-carrier-freshness-vs-disposition-ceiling","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"The conflict (freshness ≤24h vs holding on an escalated verdict) is the open question in `gap-ac971-carrier-freshness-vs-disposition-ceiling`; it is a person's call and should be answered together with GOAL-922, not by re-running the producer.","recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 5.30pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5%","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"Retiring or re-scoping AC-973 is one of the two moves inside the GOAL-922 ruling — a person's action, not a driver's; no separate escalation.","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -28.71% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"No action beyond the GOAL-922 adjudication.","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1175 landed/h vs baseline 0.2778 landed/h => ratio 0.423 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.718 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"No action beyond the GOAL-922 adjudication.","recurrenceEvaluated":true}]`，采于 2027-01-01T16:52:58Z，由 meta-driver 机械采集。
⚠️ 机制词 `criterionCwdFor` 命中【已完成】任务：gap-capability-ac8-production-face-scans-draft-acs.md[done]、gap-goal-branch-criteria-evaluated-on-goal-worktree.md[done]、gap-goal-branch-preview-trial-surface-declarable.md[done]、gap-goal926-exit-named-acs-unattainable-pre-merge.md[superseded]、gap-goal927-acs-activation-refused-on-main-root.md[superseded]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC
- [x] `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1110 --root .` ⇒ Exit 0: AC-1110's acceptance passes — no achieved AC of an active goal reads a `.quay/` carrier that is missing at the root its criterion is judged in (either the carrier resolves there, or the AC is no longer reported achieved on it).
  - 2027-01-02 本任务 worktree 实跑（读数 1）：`"verdict": "pass"` / `"cause": null` / `"reason": "acceptance passed (exit 0)"` / `payload.evaluationRoot="/data/home/yale/work/quay-worktrees/goal-GOAL-927"` ⇒ `EXIT=0`。
  - 负臂（读数 2，同一判据、只拆掉两个载体链接、不动任何代码）：`"verdict": "fail"` / `UNMET: 4 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in …` ⇒ `EXIT=1`；随后由修好的机件（同一 `syncGoalCriterionWorktrees`）重新处置 ⇒ 又 `pass`。判据能取假，正负两臂同形可对照。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 正臂 exit 0（读数 1）/ 负臂 exit 1（读数 2）并排；负臂只移除 `.quay/gate-events.jsonl` 与 `.quay/goal-round.jsonl` 两个链接，代码与判据文本零改动 ⇒ 绿不是判据自身恒真。
  - 第二层负臂（读数 3）：两条原本「achieved 但判不了」的 AC 现在**实跑通过**而不是只「文件存在」——`goal gate AC-1069` ⇒ `pass`（它要读 333 MB 的真实账本找 activation 之后的 `gate=goal` pass 事件）、`goal gate AC-1114` ⇒ `pass`。若链接指向的是一份冻结拷贝，这两条会红（快照之后写入的事件不可见）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 修的是**既有**判据 worktree 生命周期（`goal-driver` 的 `ensureGoalCriterionWorktree`：created/refreshed/**current** 三态里的第三态此前对 `.quay/` 什么都不做——生产常态恰好就是 `current`，所以载体永远补不上，正是 AC-1110 量到的「无人再判」）与**既有** `.quay/` 快照 seam（`snapshotQuayDirInto` 的 `skip` 选项，并入临时 worktree 已在用它保护已跟踪文件）。⛔ 没有第二条 worktree 管理路径、⛔ 没有新的载体读取口径（载体总体复用 AC-1110 自己的正则 `/\.quay\/.../`，不另立一份）。
  - ⛔ 未新建「重判 achieved AC」的并行环：判据仍在原来的 gate / I5 / 冻结轮转求值点上跑，本任务只让那些求值点拿到的根**可判**。
  - 顺序保证沿用 §4.10：载体处置在 `runGoalRound` 的 `criterionWorktrees` 阶段（`pass 1` 判据求值之前）同步完成。

## 读数

**为何前序 done 任务没关掉它（Finding 里那条 ⚠️ 的直接回答）**：`gap-goal-branch-criteria-evaluated-on-goal-worktree`[done] 接的是「判据 cwd = 判据 worktree」的三个求值点，`gap-goal927-activation-gate-criterion-root`[done] 接的是第四个（激活闸的 `gateRoot`/`fidelityRoot`）——**两条改的都是「在哪棵树跑」**；⛔ 没有任何一条改「跑的那棵树有没有载体」。`.quay/` 的处置只在 `created`/`refreshed` 两态发生，而生产常态是 `current`（存量 worktree 的 HEAD 不动就永远走不到建/刷）⇒ 载体永远补不上，achieved AC 永远判在 ENOENT 上。本任务补的是同一条 address 的**第二半**（carrier），⛔ 不是第三处并行机制。
**读数 1｜正臂（2027-01-02，cwd = 本任务 worktree）**
```
$ node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1110 --root .
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "payload": { "reason": "acceptance passed (exit 0)", "durationMs": 63.1962759999999,
               "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-927",
               "treeSha": "e1e94ec95ed681d28bc0f981fa021c91e725fddd" }
EXIT=0
```

**读数 2｜负臂（拆链接，判据必须转红；随后由修好的机件复原）**
```
$ ls -l /home/yale/work/quay-worktrees/goal-GOAL-927/.quay/gate-events.jsonl /home/yale/work/quay-worktrees/goal-GOAL-927/.quay/goal-round.jsonl
lrwxrwxrwx … gate-events.jsonl -> /data/home/yale/work/quay/.quay/gate-events.jsonl
lrwxrwxrwx … goal-round.jsonl   -> /data/home/yale/work/quay/.quay/goal-round.jsonl
$ rm -f <上两条链接>
$ node … quay.ts goal gate AC-1110 --root .
  "verdict": "fail",
  "reason": "acceptance failed (exit 1) — UNMET: 4 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1069 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-927 | AC-1114 reads .quay/goal-round.jsonl which is absent at the judging root …"
EXIT_NEGATIVE=1
$ node … /tmp/activate-criterion-carriers.mjs   # 只跑修好的机件（goal-driver 的 syncGoalCriterionWorktrees）
{"goal":"GOAL-927","state":"current", …,"carrierLinks":[{"ref":".quay/gate-events.jsonl","state":"linked",…},{"ref":".quay/goal-round.jsonl","state":"linked",…}],"quaySnapshot":null}
$ node … quay.ts goal gate AC-1110 --root .
  "verdict": "pass", "reason": "acceptance passed (exit 0)"   EXIT_GREEN=0
```

**读数 3｜被修的族本身现在可判（不只是「文件存在」）**
```
$ node … quay.ts goal gate AC-1069 --root .   ⇒ "verdict": "pass"  "reason": "acceptance passed (exit 0)"
$ node … quay.ts goal gate AC-1114 --root .   ⇒ "verdict": "pass"  "reason": "acceptance passed (exit 0)"
```
（AC-1069 要在一份 333 MB 的真实账本里找 activation 之后的 `gate=goal` pass 事件 ⇒ 「可判」在这里的读数是 pass，而不是 ENOENT。）
⚠️ AC-1070 / AC-1087 / AC-1097 仍各自红，成因与本任务无关（前者等载体再生、后者是 CAS 分类与 footprint 问题——见 Finding 里 meta-driver 的 handler 读数），⛔ 本任务不冒充它们的因果。

**读数 4｜机件处置读数（生产 workspace 实跑一次修好的机件，⛔ 未手拷任何文件）**
```
$ node … /tmp/activate-criterion-carriers.mjs      # 只调 listGoalRecords + syncGoalCriterionWorktrees(root=主检出)
records: 514  branch-mode goals: GOAL-030,…,GOAL-926,GOAL-927
{"goal":"GOAL-926","state":"current","carrierLinks":[{"ref":".quay/gate-events.jsonl","state":"already-linked",…},{"ref":".quay/needs-human-parking-recheck.json","state":"present-local","reason":"… is the criterion root's OWN file — not overwritten"}],"quaySnapshot":null}
{"goal":"GOAL-927","state":"current","carrierLinks":[{"ref":".quay/gate-events.jsonl","state":"linked",…},{"ref":".quay/goal-round.jsonl","state":"linked",…}],"quaySnapshot":null}
```
`present-local` 是**独立取值**（硬规则 3b）：判据根自己拥有一份该文件时⛔ 不覆盖（无人值守的 driver 不得销毁 worktree 自己的文件），读数如实报「本地有一份」而不是折成 `linked`。它是旧快照留下的残留形态，与「没有」不同形。

**读数 5｜单测（三臂：载体总体 / 六态链接机件 / `current` 修复臂）**
```
$ node --experimental-strip-types --no-warnings --test packages/quay/test/goal-preview.test.mjs
✔ AC5a: carrierRefsOf takes the `.quay/<name>.<ext>` names a record states, in ANY string field
✔ AC5b: linkCriterionCarriers resolves each ref — six distinct states, ⛔ never a boolean
✔ AC5c: a `current` criterion worktree REPAIRS its carrier resolution — the production defect
ℹ tests 8  pass 8  fail 0
$ node --experimental-strip-types --no-warnings --test plugin/test/goal-driver-criterion-worktree.test.mjs
ℹ tests 14  pass 14  fail 0
$ node --experimental-strip-types --no-warnings --test packages/quay/test/goal-preview-trial-surface.test.mjs
ℹ tests 5  pass 5  fail 0
$ npx tsc -p tsconfig.json --noEmit    ⇒ exit 0
```
AC5b 的六态里 `source-absent` / `failed`（`.quay/../escape.jsonl` 这类非 `<workspace>/.quay/<file>.<ext>` 的引用 fail-closed）/ `present-local` / `target-is-source` / `already-linked` 各自断言，⛔ 没有一个被折成布尔。

**轴（ADR-007）**
- L_D import-graph-check: files=891 edges=2974 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2027-01-02 本任务 worktree 实测）
- L_G：该轴仍暗,理由:本 diff 只在既有模块内新增一个叶子函数与一条 import 边（driver-runtime → core/goal-store-criterion-address，Layer 0 导入面已有同类边），未新增/移动模块或包边界，故未跑 god-package/detect_duplicates 一类结构测量；这是有意的范围选择，不是漏测。

## Touches
- `packages/quay/src/core/goal-store-criterion-address.ts`
- `packages/quay/src/goal-preview.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `packages/quay/test/goal-preview.test.mjs`
- `tasks/gap-meta-criterioncwdfor.md`
