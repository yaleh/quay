---
id: gap-meta-applygoaleventtocalibration-2
title: Kills issued at the driver's OUTER bound are never recorded as
  calibration kills, so the AC they keep killing reads as cheap
status: needs-human
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-1068 is not-evaluated (cause spawn, 'spawn timeout after 30000ms') for 5 consecutive rounds, while `.quay/goal-ac-cost-calibration.json`'s AC-1068 entry has killCount 0 and a sub-second max criterion duration — the outer-bound kill is invisible to the calibration, so the 'measured cost reached its bound' arm cannot fire on the one AC it exists for, and three rounds of advice were aimed at a missing deadline the record already declares.

本轮读数（divergences）= `[{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1064","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1110,AC-1111","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1064-the-goal-927-timeoutms-reading-must-key-on-the-real-child-pr.md","landedBlob":"059f3343cf00e9f7d75a743f7baae283a0f57e32","branchBlob":"5b720e8cd3c7f110642bb5f041aedebaa6027202","landedChangedAtMs":1798162532000,"branchChangedAtMs":1798871615000},"kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":1,"lastRecommendation":"Land goal/GOAL-927 first — its carrier `gap-goal-branch-unmerged-goal-927` sits in goalAcTasks as ready, parked:false, blockingDeps:[] with the worker driver alive — then let the goal driver re-judge; file nothing against AC-1064.","recurrenceEvaluated":true},{"id":"AC-1068","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 30000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":3,"lastRecommendation":"File no new task; the surviving escape is a person declaring record.timeoutMs on this AC (the same omission AC-1087's reason reports for AC-1036) plus the GOAL-927 merge that refreshes the judged record.","recurrenceEvaluated":true},{"id":"AC-1070","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 6014 chars of stdout omitted] … med artifact sha256=b59b3bf19880 but the in-tree prebuilt entry is f0925e97b655 — the run did not measure these bytes REJECT stale-build-source:shipped — shipped: build.files records plugin/vendor/quay/dist/quay.js sha256=b59b3bf19880 but the file on disk is f0925e97b655 read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical bind: RED (10 rejection(s), 0 not-evaluated reason(s))","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-goal-927-2026-12-27-ac-1070-tip","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1072","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: AC-1068 is achieved but its own criterion exits 1: UNMET: 1 build-separation requirement(s) violated: the prebuilt this root holds (f0925e97b655) is not the artifact the recorded build produced (b59b3bf1988 … [truncated, 502 chars of stderr omitted] …  but its own criterion exits 1: UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal rounds and have neither a todo/ready/needs-human task declaring goal_ac nor a","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-meta-call-deadend-ac-1072-goal-927","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1087","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — … [truncated, 692 chars of stdout omitted] … id\": \"AC-1036\", \"arm\": \"undeclared-kill\", \"file\": \"AC-1036-fence-fan-in-by-claim-generation.md\", \"message\": \"AC-1036 was killed at the gate bound (not-evaluated (spawn): acceptance failed (exit null, signal SIGTERM) — ✖ plugin/) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:append-hook\", \"ledgerBytesScanned\": 335154224, \"carrierUpdatedAt\": \"2027-01-02T07:05:43.664Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-928","subjectGoal":"GOAL-920"}},"repeatCount":2,"lastRecommendation":"No action; await GOAL-928's ruling (5.9d) like the other GOAL-920 parked ACs.","recurrenceEvaluated":true},{"id":"AC-1097","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: the detector failed but did not name AC-1096, so the folded record is still outside the population it judges: [eval]:1 node -e 'const fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const NL=String.fromCharCode(10);let base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-format=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]}).trim())}catch(","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md","landedBlob":"9f0b4530f9be89e13a0e3ca718a1c2e3fc2d3669","branchBlob":"d56c470d059fa2aec35db98c4efecf4c72c51569","landedChangedAtMs":1798497290000,"branchChangedAtMs":1798581659000},"kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1108","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — quay-native mcp: serving tasks from /data/home/yale/work/wesep-js/tasks, ADRs from /data/home/yale/work/wesep-js/adr, meta from /data/home/yale/work/wesep-js/meta quay-native mcp: serving tasks from /data/home/yal … [truncated, 636 chars of stderr omitted] … /yale/work/quay/adr, meta from /data/home/yale/work/quay/meta quay-native mcp: serving tasks from /data/home/yale/work/quay/tasks, ADRs from /data/home/yale/work/quay/adr, meta from /data/home/yale/work/quay/meta","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-domain-history-real-project-evaluation","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1113","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 GOAL-932 exit-condition AC(s) are not judgeable: AC-1109 still draft","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-goal932-exit-closure-meter-for-range-blind-criterion","status":"todo","blockingDeps":["gap-domain-history-real-project-evaluation","gap-domain-history-release-standalone-verification"]}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1114","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: 1 AC(s) read active-goal-violated (criterion false, no in-flight task) in 6+ of the last 8 goal rounds and have neither a todo/ready/needs-human task declaring goal_ac nor an open draft-GOAL adjudication on their goal: AC-1068(GOAL-927)","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1114-a-gap-the-goal-driver-reads-as-spawn-eligible-must-either-ge.md","landedBlob":"ea17cfbe1c3bc7057acd4df286f81a4dc9d80163","branchBlob":"86685e7000f85d0a77deba0ca7a30bc2723958c4","landedChangedAtMs":1798651601000,"branchChangedAtMs":1798699190000},"kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":3,"lastRecommendation":"Add a goal_ac carrier for AC-1068 (that is the single upstream item), rather than a third filing on this chain.","recurrenceEvaluated":true},{"id":"AC-1124","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: no runnable undecidability sweep at scripts/analysis/goal-undecidability-sweep.mjs - the rule that decides whether an achieved AC is decidable at the judging root exists only inside one record criterion, so it can be neither revised nor cross-checked by execution","recordState":"record-behind-branch","recordBehindBranch":{"branch":"goal/GOAL-927","file":"goals/AC-1124-the-judging-root-decidability-rule-must-be-carried-by-a-runn.md","landedBlob":"c8c3fa38ee528c9e3d6436d961767f4f8c616954","branchBlob":"500fab015907f122a8c44690a4d1f5cbfef26b97","landedChangedAtMs":1798829056000,"branchChangedAtMs":1798831899000},"kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-ac1124-undecidability-sweep-crosschecked"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7805953227038889,\"ciHigh\":-0.16170016609532545,\"pointEstimate\":-0.46255246158035734}","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":5,"lastRecommendation":"A person disposes GOAL-922 and the three older GOAL-918 drafts; no decision is filed from this round because pendingAdjudication already names GOAL-922 and a second draft is the measured defect.","recurrenceEvaluated":true},{"id":"AC-971","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — main-metric carrier is 77.9h old (>24h): re-measure with plugin/scripts/throughput-ab.ts","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"taskId":"gap-ac971-carrier-freshness-vs-disposition-ceiling","status":"needs-human"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 5.30pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5%","kind":"achieved-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -28.71% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1175 landed/h vs baseline 0.2778 landed/h => ratio 0.423 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.718 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"parked","carrier":{"draftGoalId":"GOAL-922","subjectGoal":"GOAL-918"}},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true}]`，采于 2027-01-02T07:30:08Z，由 meta-driver 机械采集。
⚠️ 机制词 `applyGoalEventToCalibration` 命中【已完成】任务：gap-ac1087-carrier-derivation-version-invalidation.md[done]、gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted.md[done]、gap-meta-applygoaleventtocalibration.md[done]、gap-meta-goal-ac-cost-calibration-check.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC
- [x] `node --test plugin/test/meta-driver-spawn-kill-calibration.test.mjs` ⇒ The new test drives a fixture gate child that is SIGKILLed at the driver's outer bound (not at the record's inner deadline) and asserts that AC's calibration entry gains killCount > 0 with declaredTimeoutMsAtKill equal to the record's declared value; a kill at the outer bound must be recorded as a kill, never as 'no data'.

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

> 标题规范化：`## AC（draft）`/`## DoD（draft）` 改回 `## AC`/`## DoD`。`（draft）` 变体只在 finding 形的四件套判定里被识别（`SHAPE_SECTIONS.finding`），而 `task check` 的 execute→done 闸（`sectionAfterHeading(body, ["AC","Acceptance Criteria"])`）按**字面**匹配标题 ⇒ 保留 `（draft）` 时它读到 0 个 AC 复选框、永远判 FAIL（实测 `0/0 AC checkboxes checked`），本任务的勾永远传不到 done 闸。这是标题标签问题，不改任何判据内容。

## Evidence

环境：worktree `/data/home/yale/work/quay-worktrees/gap-meta-applygoaleventtocalibration-2`，branch `task/gap-meta-applygoaleventtocalibration-2`，已 merge develop `48817c71f4`。实现提交 `f0d65776d8`。

### 缺陷的真实形态（在真实 store 上实测，⛔ 不是转述）

- `goals/AC-1068-*.md` 声明 `timeoutMs: 15000`；驱动者的外层界 = 15000 + `GOAL_DRIVER_SPAWN_GRACE_MS`(15000) = **30000ms**，与 meta 轮 divergence 的 `spawn timeout after 30000ms` 逐字对上。
- `.quay/goal-ac-cost-calibration.json` 的 AC-1068 条目：`{"maxDurationMs": 214.514451, "durationSamples": 719, "killCount": 0, "lastKillReason": ""}`。⇒ 五轮被杀，载体里 **0 次杀**、成本 **214ms**。
- 原因不是谓词错，而是**没有行**：被 SIGKILL 的 `goal gate` 子进程是 `gate:"goal"` 行的唯一写入者，它的 SIGTERM handler 只放锁后 `process.exit(143)`，一行都不写。载体是账本的派生 ⇒ 账本没有 ⇒ 载体没有 ⇒ AC-1087 的两条臂（未声明界的界杀 / 达到自身界 60%）在**唯一为它存在的那条 AC 上永远不可能触发**。

### AC① — 外层界杀落成一行账本、并被那**唯一一次 fold** 折成 kill

命令：`node --no-warnings --experimental-strip-types --test plugin/test/meta-driver-spawn-kill-calibration.test.mjs`
⇒ `ℹ tests 3 / ℹ pass 3 / ℹ fail 0`（约 4.8s）。三条臂：

- **臂①（判据本体）**：fixture AC 声明 `timeoutMs: 15000`（内层界），驱动者的外层界设 `spawnTimeoutMs: 1200`。`gateCriterion` 的读数仍是 `{"verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 1200ms (SIGKILL): …","cause":"spawn"}`；账本落 **1 行** `gate:"goal"`：
  `{"cause":"timeout","killedBy":"driver-outer-bound","appliedTimeoutMs":1200,"declaredTimeoutMs":15000,"durationMs":3215}`；
  `openAcCostCalibration` 折出 `{"maxDurationMs":3215,"durationSamples":1,"killCount":1,"declaredTimeoutMsAtKill":15000}`。
  两个界**不同**（1200 < 15000）⇒ 这条杀只可能是外层界的，不可能是记录自己的 deadline；`declaredTimeoutMsAtKill` 取的是**记录声明**（15000）而**不是**杀它的界（1200），且该 lookup 在测试里被故意设成返回 `null` ⇒ 证明声明来自**行本身**（记录 frontmatter 可变，事后抬高声明不得改写历史）。
- **臂②（负控制）**：记录不声明 `timeoutMs`、`QUAY_ACCEPTANCE_TIMEOUT_MS=400`，外层界给 60000 ⇒ 子进程自己杀自己的 criterion 并写自己的行（`cause=timeout`，**无** `killedBy`/`appliedTimeoutMs`），驱动者**不**追加第二行：`rows.length === 1`、折出 `killCount: 1`、`declaredTimeoutMsAtKill: null`（声明为空的 AC 仍读作「未声明」）。
- **臂③（负控制）**：`driverOuterBoundKillMs` 按**行首**判定 —— `spawn timeout after 30000ms (SIGKILL): …` ⇒ 30000；`spawn … ENOENT` / `spawn E2BIG` ⇒ null；停机消息（正文同时含 `spawn` 与 `SIGKILL`）⇒ null；一条**引用**了旧界 `spawn timeout after 120000ms` 的 `E2BIG` 消息 ⇒ null。

**判据能取假（四个方向，逐条实跑，改坏即红）**：

| 把实现改坏 | 红的臂 | 实际断言消息 |
|---|---|---|
| 不记录（`if (false && …)` 短路） | ① | `exactly one row must carry the kill (got [])` |
| fold 退回用调用方的 lookup（忽略行内声明） | ① | `declaredTimeoutMsAtKill` ≠ 15000 |
| 任何 `not-evaluated` 都记一行（双计） | ② | `the CHILD wrote the only row — the driver must not add a second` |
| 判定改成子串（去掉 `^` 锚） | ③ | 引用了旧界的那条 `E2BIG` 被判成 120000 |

### 修好之后的读数（同一条生产杀会发生什么）

同一条 `spawn timeout after 30000ms` 现在会在账本落一行、载体折成 `killCount ≥ 1` 且 `maxDurationMs ≥ 30000`；AC-1087 的「达到自身界 60%」臂（30000 ≥ 15000×0.6）第一次能在 AC-1068 上触发。⛔ 这不是「把一条 AC 判红」，而是把一条**一直为真却读不到**的事实变成可读 —— 之前 `214ms` 是「账本里有什么」的诚实回答，同时是「这条判据花多少」的谎言。

### 机制归属（DoD② — 修既有链，⛔ 未新建并行机制）

- 账本仍是唯一真源：`recordDriverOuterBoundKill` 只**追加一行**，不写载体、不建第二份派生。
- fold 仍只有一份：`applyGoalEventToCalibration`；载体仍由它派生 `killCount` / `declaredTimeoutMsAtKill`。
- 已 done 的四条前置各自补的是别的洞（谓词口音 `gap-meta-applygoaleventtocalibration`、全史载体 `gap-ac1087-…`、界杀臂可运行 `gap-ac1116-…`、checker 四态 `gap-meta-goal-ac-cost-calibration-check`）——**它们都没有覆盖「驱动者自己的界杀掉子进程」这个写入点**，那里此前是空的；本次补的就是它，且沿用它们的谓词与载体。

### 轴的读数（ADR-007）

- L_D import-graph-check（本 worktree）：valueSccs=0 typeSccs=0 reverseEdges=0
- L_G 该轴仍暗,理由:本轮未做包级分解/重复抽象测量，改动只是在一既有模块内补一个生产者、未移动模块边界

### scoped 门

`bash scripts/test.sh --for-task gap-meta-applygoaleventtocalibration-2 --allow-thin` ⇒ exit 0（`ℹ tests 312 / ℹ pass 312 / ℹ fail 0`，scoped 静态检查全 PASS）。anti-drift：`ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (6 glob(s))`。`registry-bare-filename-scan --check` ⇒ PASS。`npx tsc --noEmit -p packages/*/` ⇒ 0 error。

### 第二轮（worktree 续跑，2027-01-02）——上一轮只被 suite 单飞拒绝拦下，本轮实跑全绿

上一轮 exited-not-landed 的**唯一**原因不是判据红，而是 `full-suite-runner` 的单飞拒绝（`state=running, pid=39417`）——**那一轮一条测试都没跑过**。本轮在 worktree 内重跑，逐条读数：

| 检查 | 命令 | 读数 |
|---|---|---|
| AC 本体 | `node --test plugin/test/meta-driver-spawn-kill-calibration.test.mjs` | exit 0，`tests 3 / pass 3 / fail 0`（4.97s） |
| scoped 门 | `scripts/test.sh --for-task … --allow-thin` | exit 0，`tests 312 / pass 312 / fail 0` |
| verify-run（driver 机件） | `worker-driver.ts --verify-run` | `classification=green`，`exitCode=0`，`mustFix=[]`，`failures=[]`（wallMs 68132） |
| 反漂移 | `anti-drift-touches-check.ts` | `ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (6 glob(s))` |
| 裸文件名扫描 | `registry-bare-filename-scan.ts --check` | PASS，`none in dead set (after=15)` |
| develop 合并 | `git merge develop` | 干净合并，0 conflict；merge 后 `git rev-list --left-right --count develop...HEAD` = `0 7`（develop 已全数并入） |

scoped-gate cache 已按 develop `48817c71f4` 写入（`scoped-gate-cache-written`）。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `plugin/test/meta-driver-spawn-kill-calibration.test.mjs`
- `tasks/gap-meta-applygoaleventtocalibration-2.md`

## Blocker

**2027-01-02T12:25:57.713Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T12:25:57.683Z reason="another runner is already in flight (state=running, pid=26440); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：4db843fd-680e-44bd-99e5-5da5de1f91fa

## Needs-Human

**执行 2027-01-02T12:25:58.069Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T12:25:57.683Z reason="another runner is already in flight (state=running, pid=26440); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：4db843fd-680e-44bd-99e5-5da5de1f91fa
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-meta-applygoaleventtocalibration-2~wk-prod-anchor~1798890293130-49c90c.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-meta-applygoaleventtocalibration-2-wk-prod-anchor.log
