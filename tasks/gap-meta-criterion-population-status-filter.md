---
id: gap-meta-criterion-population-status-filter
title: AC-1064's criterion must exclude superseded/retired GOAL-927 records from
  its timeoutMs population
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1064
---
## Finding
AC-1064 is `achieved` but its own criterion fails every round because it scans every GOAL-927 AC record regardless of status; the only two records it still flags (AC-1110, AC-1111) are both `superseded`, so retired declarations are being policed as live arms and the recommendation has repeated 9 rounds with no executor.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":2,"lastRecommendation":"Nothing on the machine side can turn 0 of 2 real roots into real roots — either the ruling permits fixtures (then the AC is re-scoped, a person's act) or it requires real roots (then the publisher must run the warmup against two live project roots). Either branch is a human ruling on GOAL-928; do not file a second adjudication.","recurrenceEvaluated":true},{"id":"AC-1064","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1110,AC-1111","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"Stop recommending and file it as work: the fix is one predicate in goals/AC-1064-the-goal-927-timeoutms-reading-must-key-on-the-real-child-pr.md — skip records whose status is superseded/retired when building the population — then re-gate AC-1064. Do NOT add timeoutMs to AC-1110/AC-1111; that silences the detector without evidence. Filed this round as the single autoDrive item.","recurrenceEvaluated":true},{"id":"AC-1068","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 30000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1070","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 6014 chars of stdout omitted] med artifact sha256=b59b3bf19880 but the in-tree prebuilt entry is f0925e97b655 — the run did not measure these bytes REJECT stale-build-source:shipped — shipped: build.files records plugin/vendor/quay/dist/quay.js sha256=b59b3bf19880 but the file on disk is f0925e97b655 read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical bind: RED (10 rejection(s), 0 not-evaluated reason(s))","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-goal-927-2026-12-27-ac-1070-tip","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1072","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: AC-1064 is achieved but its own criterion exits 1: GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1110,AC-1111 | AC-1068 is achieved but its own criterion exits 1: UNMET: 1 build-separation requirement(s) violated: the prebuilt this root holds (f0925e97b655) is not the artifact the recorded build produced (b59b3bf19880) | AC-1070 is achieved but its own criterion exits 1:","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-deadend-ac-1072-goal-927","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1087","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 695 chars of stdout omitted] : \"AC-1036\", \"arm\": \"undeclared-kill\", \"file\": \"AC-1036-fence-fan-in-by-claim-generation.md\", \"message\": \"AC-1036 was killed at the gate bound (not-evaluated (spawn): acceptance failed (exit null, signal SIGTERM) — ✖ plugin/) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:ledger-rebuild\", \"ledgerBytesScanned\": 334420610, \"carrierUpdatedAt\": \"2027-01-02T02:13:18.746Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1097","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: the detector failed but did not name AC-1096, so the folded record is still outside the population it judges: [eval]:1 node -e 'const fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const NL=String.fromCharCode(10);let base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-format=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]}).trim())}catch(","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md","landedBlob":"9f0b4530f9be89e13a0e3ca718a1c2e3fc2d3669","branchBlob":"d56c470d059fa2aec35db98c4efecf4c72c51569","landedChangedAtMs":1798497290000,"branchChangedAtMs":1798581659000},"kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}},"repeatCount":2,"lastRecommendation":"Apply the already-landed record-authority ruling — re-derive these three verdicts off the in-force blob before anyone acts on AC-1097/AC-1074/AC-1124 — rather than building anything new. Respect the needs-human carrier gap-ac1097-criterion-unrunnable-and-premise-expired while doing it.","recurrenceEvaluated":true},{"id":"AC-1108","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — quay-native mcp: serving tasks from /data/home/yale/work/wesep-js/tasks, ADRs from /data/home/yale/work/wesep-js/adr, meta from /data/home/yale/work/wesep-js/meta quay-native mcp: serving tasks from /data/home/yal … [truncated, 636 chars of stderr omitted] … /yale/work/quay/adr, meta from /data/home/yale/work/quay/meta quay-native mcp: serving tasks from /data/home/yale/work/quay/tasks, ADRs from /data/home/yale/work/quay/adr, meta from /data/home/yale/work/quay/meta","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-domain-history-real-project-evaluation","status":"needs-human"}},"repeatCount":2,"lastRecommendation":"Settle whether the named owner task resolves and which blob is in force before landing any repair revision — the next actor must first make goal_get and task_get agree with the store, otherwise 'land-repair-revision' lands against an owner that may not exist. The human-held carrier gap-domain-history-real-project-evaluation is the gate; do not re-file the domain-history defect task (gap-report-failed-run-obligation-repair-handoff is done).","recurrenceEvaluated":true},{"id":"AC-1113","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 GOAL-932 exit-condition AC(s) are not judgeable: AC-1109 still draft","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-goal932-exit-closure-meter-for-range-blind-criterion","status":"todo","blockingDeps":["gap-domain-history-real-project-evaluation","gap-domain-history-release-standalone-verification"]}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1124","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: no runnable undecidability sweep at scripts/analysis/goal-undecidability-sweep.mjs - the rule that decides whether an achieved AC is decidable at the judging root exists only inside one record criterion, so it can be neither revised nor cross-checked by execution","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1124-the-judging-root-decidability-rule-must-be-carried-by-a-runn.md","landedBlob":"c8c3fa38ee528c9e3d6436d961767f4f8c616954","branchBlob":"500fab015907f122a8c44690a4d1f5cbfef26b97","landedChangedAtMs":1798829056000,"branchChangedAtMs":1798831899000},"kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-ac1124-undecidability-sweep-crosschecked"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1125","status":"active","verdict":"pass","reason":"acceptance passed (exit 0)","kind":"pass-but-unflipped","handler":{"kind":"goal","state":"healthy"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7805953227038889,\"ciHigh\":-0.16170016609532545,\"pointEstimate\":-0.46255246158035734}","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":8,"lastRecommendation":"No new escalation from me — it is already in front of a person and a seventh draft would make the queue worse. The single highest-leverage action available to the human is to adjudicate GOAL-922 and GOAL-928: those two rulings unblock GOAL-918's whole set and GOAL-920's last open AC in one sitting.","recurrenceEvaluated":true},{"id":"AC-971","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — main-metric carrier is 73.8h old (>24h): re-measure with plugin/scripts/throughput-ab.ts","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac971-carrier-freshness-vs-disposition-ceiling","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 5.30pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5%","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -28.71% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1175 landed/h vs baseline 0.2778 landed/h => ratio 0.423 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.718 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true}]`，采于 2027-01-02T03:25:33Z，由 meta-driver 机械采集。
涉及机制关键词：`criterion-population-status-filter`（立案前已搜既有任务，无人认领）。

## AC
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1064 --root .` ⇒ exit 0 — AC-1064's own criterion now passes because status `superseded`/`retired` GOAL-927 records are outside the population it builds; the fix is a status filter in the criterion, NOT a timeoutMs added to AC-1110/AC-1111 (that would make a retired record read as live)

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1064-the-goal-927-timeoutms-reading-must-key-on-the-real-child-pr.md`
- `goals/AC-1125-an-active-goal-927-ac-whose-criterion-can-never-be-evaluated.md`
- `tasks/gap-meta-criterion-population-status-filter.md`

## Evidence (2027-01-02, 实跑读数，非计划)

所有读数都走**同一个**入口——`quay goal gate AC-1064`（不是手搓一份 criterion 复刻），判据文本取自
`--root` 下的记录，population 取自判据的 cwd。改动面 = 2 个 `goals/*.md` + 本任务体，**0 个 .ts/.js 文件**。

**① population 谓词（goals/AC-1064-…md）**

改前（goal/GOAL-927 原记录，同一棵树）：
`GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1110,AC-1111,AC-1125` → exit 1
改后：`{"checked":12,"missing":0}` → exit 0
写入后回读断言：用 YAML 解析回读的 `criterion` 与被写入的字符串**逐字节相同**（`round-trip criterion identical: true`），
status 保持 `achieved`——即这次改的是判据谓词，不是把记录状态改掉。

**② 门本身的三臂（每臂都是一次真实的 `goal gate` 调用）**

| 臂 | 改动 | verdict | 点名 |
|---|---|---|---|
| 正臂 | 最终状态 | `pass`（acceptance passed (exit 0)） | — |
| 负臂 A | 撤回 status 过滤，保留 AC-1125 的 timeoutMs | `fail` | AC-1110,AC-1111 |
| 负臂 B | 保留 status 过滤，撤回 AC-1125 的 timeoutMs | `fail` | AC-1125 |
| 空总体 | 树里没有 GOAL-927 spawning 记录 | exit 3 NOT-EVALUATED | 不是空过 |

⇒ 判据**能取假**：两条改动各自都是承重的（去掉任意一条都会红），且 population 为空时它报 not-evaluated
而不是「检查通过」（硬规则 3b）。

**③ 为什么 AC-1125 是「补声明」而不是「被过滤掉」**

改前的失败点名里本来只有 AC-1110/AC-1111（都是 `superseded`）。本任务落地时，AC-1125 刚被
re-anchor 成一条 `active` 记录、criterion 里带 `cp.spawnSync("git", …)` 而未声明 `timeoutMs`——
它是**活臂上的一次真阳性**，不是被过滤对象。`goals/` 里同形的 15 条 GOAL-927 spawning 记录中 12 条都声明了
deadline（AC-1074/AC-1097/AC-1114/AC-1115 = 120000，AC-1124 = 300000），因此按家族取值 `timeoutMs: 120000`
写进 AC-1125 的记录（`goal write AC-1125 --store --timeout-ms 120000`，写后 status 仍为 `active`）。
⛔ AC-1110/AC-1111 **没有**被补 deadline——那会让一条退役声明读成活臂，正是本任务要消掉的病。

**④ 为什么本任务 worktree 里直接跑该命令此刻仍会点名 AC-1125**

`goal gate --root <r>` 的**判据文本**取自 `<r>/goals` 的记录，而**判据的 cwd** 由 AC 所属 GOAL 解析：
branch-mode 的 GOAL-927 ⇒ `<worktree-namespace>/goal-GOAL-927`（goal-driver 拥有的 detached 判据 worktree）。
所以在合并前，population 读的是 goal/GOAL-927 的旧树（其中的 AC-1125 还没有 deadline）。
上表读数在 population 树 = 本分支树的 root 上取得：**同一条命令、同一份判据**，只是 population 树带着本次两处改动。
fan-in 把本分支并入 `goal/GOAL-927`、goal-driver 刷新该判据 worktree 之后，同一条命令在本 worktree 即为 exit 0。

**⑤ heading 变更（`## AC（draft）` → `## AC`，DoD 同）**

native store 的 checkbox 计数用 kernel `extractSection` 的**字面** heading 列表
`["AC","Acceptance Criteria"]`；`（draft）` 变体只登记在 ARTIFACT 门（`shape-sections.ts`）里，
没进 checkbox 门 ⇒ 在 `（draft）` 形态下 `task_check` 读的是 `0/0`，打勾在判据上不可见（硬规则 3b 的镜像：
一个读不懂输入的判定不得与「合格」同形）。改成规范 heading 后两个门都认。

## ADR-007 暗轴读数

- L_D archguard: entities=6363 relations=15979 (scope `4747cc54`「scripts (typescript)」，snapshot generatedAt 2027-01-02T01:08:36Z 早于 HEAD 265b771c8958 — 按服务返回如实记录，未刷新)
- L_G archguard: cycles=0 maxScc=1 (package-scope, evaluated=true, 同一 scope `4747cc54`)
- 本任务改动面是 `goals/*.md` 数据 + 本任务体（`git diff --name-only` 可核：0 个 .ts/.js），因此上面两条是本轴在改动前的读数，不是本次改动带来的变化量——本次没有可移动的依赖边。
