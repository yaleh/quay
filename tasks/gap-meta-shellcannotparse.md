---
id: gap-meta-shellcannotparse
title: AC-1116's criterion cannot compile and is being scored as a violated
  requirement — repair the record and stop reading an interpreter parse crash as
  a verdict
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1116
---
## Finding
AC-1116 (GOAL-927, status active) is recorded `fail` every round although nothing is measured: its stored `node -e` payload does not compile (`Unexpected token 'if'`), and the runner's parse-before-execute question (`shellCannotParse`, `sh -n`) passes because the shell text itself is fine — so a payload compile crash becomes 'this requirement is violated'.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":4,"lastRecommendation":"None from me — GOAL-928 is the carrier (accept fixture evidence and re-scope AC-1020, or run the warmup on two real project roots). Re-stating it would be the 4th identical round.","recurrenceEvaluated":true},{"id":"AC-1064","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1114","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":10,"lastRecommendation":"Do not file a 10th item. The one executable move is unchanged and is not a worker task: land the existing record-timeout guard from goal/GOAL-927 into the tree the goal store writes from, then write --timeout-ms through the store for AC-1114/AC-1115/AC-1036 — that belongs to whoever holds the GOAL-927 goal-branch merge.","recurrenceEvaluated":true},{"id":"AC-1070","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 5328 chars of stdout omitted] ct:stale-product — shipped report failed per-report validation: the product manifest moved since this report was written: recorded 7966659f93e5 ≠ live d6a798edb126 (first differing module plugin/scripts/driver-runtime.ts: recorded sha256=d8ef2bf49a2f vs live fa204a585c15) read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical bind: RED (6 rejection(s), 0 not-evaluated reason(s))","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-goal-927-2026-12-27-ac-1070-tip","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"No new carrier: the ruling is on gap-meta-call-goal-927-2026-12-27-ac-1070-tip; once that task is adjudicated, the producer needs one re-run against the current product manifest — a routine refresh, not new work to author.","recurrenceEvaluated":true},{"id":"AC-1072","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: AC-1064 is achieved but its own criterion exits 1: GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1114 | AC-1070 is achieved but its own criterion exits 1: | AC-1114 is achieved but its own criterion exits 1: UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal rounds and have neither a todo/ready/needs-human task declaring goal_ac nor a","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-deadend-ac-1072-goal-927","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"Nothing to file; the outstanding ruling on gap-meta-call-deadend-ac-1072-goal-927 should cover the whole GOAL-927 dead-end cluster (AC-1064 root, AC-1072/AC-1070 witnesses) so one human decision closes all three.","recurrenceEvaluated":true},{"id":"AC-1087","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 692 chars of stdout omitted] id\": \"AC-1036\", \"arm\": \"undeclared-kill\", \"file\": \"AC-1036-fence-fan-in-by-claim-generation.md\", \"message\": \"AC-1036 was killed at the gate bound (not-evaluated (spawn): acceptance failed (exit null, signal SIGTERM) — ✖ plugin/) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:append-hook\", \"ledgerBytesScanned\": 324653315, \"carrierUpdatedAt\": \"2026-12-30T23:26:28.836Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":4,"lastRecommendation":"Keep the prior instruction: fold it into the AC-1064 fix (same guard, same writing tree, AC-1036 in the same backfill pass) and do not wait on GOAL-928 for it.","recurrenceEvaluated":true},{"id":"AC-1097","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: the detector failed but did not name AC-1096, so the folded record is still outside the population it judges: [eval]:1 node -e 'const fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const NL=String.fromCharCode(10);let base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-format=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]}).trim())}catch(","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}},"repeatCount":1,"lastRecommendation":"The ruling on that named task decides it: repair the criterion's population (anchor it on the folded record) or retire the AC. No new task — the carrier exists.","recurrenceEvaluated":true},{"id":"AC-1108","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — quay-native mcp: serving tasks from /data/home/yale/work/wesep-js/tasks, ADRs from /data/home/yale/work/wesep-js/adr, meta from /data/home/yale/work/wesep-js/meta quay-native mcp: serving tasks from /data/home/yal … [truncated, 636 chars of stderr omitted] … /yale/work/quay/adr, meta from /data/home/yale/work/quay/meta quay-native mcp: serving tasks from /data/home/yale/work/quay/tasks, ADRs from /data/home/yale/work/quay/adr, meta from /data/home/yale/work/quay/meta","kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-domain-history-compact-answer-pilot"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1113","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 GOAL-932 exit-condition AC(s) are not judgeable: AC-1109 still draft","kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-goal932-exit-closure-meter-for-range-blind-criterion"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1114","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal rounds and have neither a todo/ready/needs-human task declaring goal_ac nor an open draft-GOAL adjudication on their goal: AC-1064(GOAL-927)","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":1,"lastRecommendation":"No new task: it resolves the moment AC-1064's timeout backfill lands. The parked carrier is a human declaration and must not be unparked by a mechanism.","recurrenceEvaluated":true},{"id":"AC-1116","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — [eval]:1 const fs=require(\"fs\");const NL=String.fromCharCode(10);let raw=\"\";try{const fd=fs.openSync(\".quay/gate-events.jsonl\",\"r\");const st=fs.fstatSync(fd);const len=Math.min(st.size,4*1024*1024);const buf=Buff … [truncated, 2164 chars of stderr omitted] … textifyScript (node:internal/vm:194:14) at compileScript (node:internal/process/execution:388:10) at evalTypeScript (node:internal/process/execution:260:22) at node:internal/main/eval_string:71:3 Node.js v24.21.0","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7805953227038889,\"ciHigh\":-0.16170016609532545,\"pointEstimate\":-0.46255246158035734}","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":4,"lastRecommendation":"No further decision from me (pendingAdjudication is non-null; a second draft GOAL is the measured re-filing loop). The human settles GOAL-922: retire/re-scope GOAL-918, or rule the measurement invalid and re-freeze.","recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 5.30pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5%","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"Part of the GOAL-922 ruling, not a separate action: whichever way GOAL-918 is re-scoped, AC-973's achieved status must be reconciled with its breached guardrails by that ruling rather than by re-running the same carrier.","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -28.71% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"Nothing new can be measured here; it is one of the three ACs (with AC-968/AC-975) the GOAL-922 ruling has to dispose of.","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1175 landed/h vs baseline 0.2778 landed/h => ratio 0.423 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.718 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":1,"lastRecommendation":"Quote 0.423 inside the GOAL-922 ruling — it is the strongest single number for 'the measurement itself is suspect' — rather than treating it as a task to be worked.","recurrenceEvaluated":true}]`，采于 2026-12-30T23:42:51Z，由 meta-driver 机械采集。
涉及机制关键词：`shellCannotParse`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1116 --json --root . 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=s.slice(s.indexOf("{"));let c;try{c=JSON.parse(b).criterion}catch(e){}if(typeof c!=="string"||!c.trim()){console.error("NOT-EVALUATED: AC-1116 criterion unreadable from the canonical store");process.exit(3)}const cp=require("child_process");if(cp.spawnSync("sh",["-n","-c",c],{encoding:"utf8"}).status!==0){console.error("UNMET: AC-1116 criterion is not shell-parseable");process.exit(1)}const q=String.fromCharCode(39);const dq=String.fromCharCode(34);const re=new RegExp("^node[\\s\\S]*?-e\\s*["+q+dq+"]([\\s\\S]*)["+q+dq+"][\\s\\S]*$");const m=re.exec(c.trim());if(!m){console.error("NOT-EVALUATED: AC-1116 criterion is not a node -e payload this check can judge");process.exit(3)}try{new Function(m[1])}catch(e){console.error("UNMET: AC-1116 stored criterion payload does not compile: "+e.message);process.exit(1)}console.log(JSON.stringify({ok:true,payloadBytes:m[1].length}))})'` ⇒ The canonical store serves a criterion for AC-1116 that the shell parses AND whose embedded node program parses, so a run of it produces a real verdict (pass/fail/not-evaluated) instead of an interpreter compile crash; and the runner no longer scores a payload parse failure as a violated requirement.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**① 判据从 canonical store 取出后真的可运行（AC 的实跑读数，worktree `gap-meta-shellcannotparse`）**

- AC 原文的命令逐字执行 ⇒ `{"ok":true,"payloadBytes":3125}`，exit **0**。
- **判据能取假**：把 develop 里仍存的旧记录（`git show develop:goals/AC-1116-…md`）换进工作树后，**同一条**判据 exit **1**：
  `UNMET: AC-1116 stored criterion payload does not compile: Unexpected token 'if'` —— 正是 finding 里那个报错。
  换回后 `git status --porcelain goals/` 为空（文件逐字复原）。
- 修好的记录经 runner 实跑产出**真判定**：`code=3`、cause `declared`、reason
  `NOT-EVALUATED: .quay/goal-ac-cost-calibration.json could not be read (ENOENT) CAUSE=carrier-absent`
  （该载体在本 worktree 根不存在 —— 是「量不到」，不是编译崩溃）。

**② runner 不再把 payload 编译崩溃记成「违反」**

- develop 存的旧记录（`)if(` 粘连），修前 `verdict:"fail"` @53–60ms；修后经 `runAcceptance`：
  `code=null shellUnparsable=false payloadUnparsable=true` ⇒
  `not-evaluated (unparsable): criterion payload does not compile — it never ran (SyntaxError: Unexpected token 'if')`。
- 反面对照（同一个 gate 必须仍能判 fail）：能编译且 exit 1 的 payload ⇒ `fail`；ESM payload（`import`/顶层 `await`）⇒ `fail`。

**③ 为什么要两个解析器（不是过度设计）**

对本 store 全部 **135** 条 `node -e` 判据实测：**10** 条（AC-187/202/921/923/926/938/941/951/1021/1023）
**只能**按 module 解析；只用 script-body 解析会把 10 条健康判据误判成 unparsable。反方向（脚本解析接受而两种 node 解析都拒绝）实测 **0** 例。

**④ 测试**

- `node --test packages/quay/test/goal-gate-verdict-mapping.test.mjs` ⇒ 23 pass / 0 fail
  （新增：mapping 三态臂 + 真实 spawn 臂：`)if(` 形状 + 三条负控制）。
- `node --test packages/quay/test/acceptance.test.mjs` ⇒ 50 pass / 0 fail
  （新增 F1：`quay gate` 台账记 `not-evaluated` 而非 `fail`；以及「能编译且 exit 1 仍记 fail」的负控制）。

**⑤ scoped gate（与 fan-in 同一条命令）**

- `bash scripts/test.sh --for-task gap-meta-shellcannotparse --allow-thin` ⇒ exit **0**
  （tests 178 / pass 178 / fail 0 / skipped 0）。
- `worker-driver.ts --verify-run` 本会话先跑到它自己的 300s 上限（`exitCode:null` ⇒ not-evaluated，不是红），
  故上面这次是同一 argv 直接跑完的读数。

**⑥ 不新建并行机制**

改动落在**既有**的唯一 choke point `core/acceptance-runner.ts`（gate 与 goal store 共用；`gate/shared/acceptance-runner.ts` 是它的转发面），
在既有 `shellCannotParse` 旁边补齐「程序层」那半句问句；⛔ 没有新 checker 脚本、没有第二个判定函数
（`verdictFromAcceptance` 仍是唯一映射，新状态只是它入参的一个字段）。

---

## ADR-007 dark-axis record

- L_G archguard: cycles=0, maxScc=1 — package-granularity dependency cycles over "src (typescript)"
  (scope key 26b300e9, generatedAt 2026-12-30T20:05:38.517Z; the tool itself reports this snapshot
  STALE against HEAD 5693b092e). This change adds only the `node:vm` BUILTIN, so it creates no
  internal module edge — the reading cannot move on it.

## Touches
- `goals/AC-1116-a-goal-927-acceptance-arm-whose-declared-timeoutms-is-too-sm.md`
- `packages/quay/src/core/acceptance-runner.ts`
- `tasks/gap-meta-shellcannotparse.md`
- `packages/quay/test/acceptance.test.mjs`
- `packages/quay/test/goal-gate-verdict-mapping.test.mjs`
