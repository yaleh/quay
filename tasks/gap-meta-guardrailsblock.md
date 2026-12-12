---
id: gap-meta-guardrailsblock
title: throughput-ab 生产载体不产出 guardrails 块：AC-973 的护栏半（首次落地率 / worker rounds
  P50,P95 / 回归与人工干预每 landed task）无产出者
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-973
---
## Finding
plugin/scripts/throughput-ab.ts writes .quay/throughput-ab.json with baseline/candidate/bootstrap/complexity but never emits the guardrails block AC-973's criterion reads, so an active goal criterion can never turn green and no task declares goal_ac: AC-973.

本轮读数（divergences.AC-973.reason）= `"acceptance failed (exit 1) — carrier has no guardrails block: only the benefit side of the exit condition is carried"`，采于 2026-12-12T10:27:11Z，由 meta-driver 机械采集。
涉及机制关键词：`guardrailsBlock`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/throughput-ab.test.mjs && node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));const g=d.guardrails;if(!g||g.evaluated!==true){console.error('carrier has no evaluated guardrails block');process.exit(1)}const n=v=>typeof v==='number'&&Number.isFinite(v);for(const k of ['firstLandingRate','regressionPerLandedTask','humanInterventionPerLandedTask']){const o=g[k];if(!o||!n(o.baseline)||!n(o.candidate)){console.error('missing numeric baseline/candidate for '+k+' (null is not 0)');process.exit(1)}}const w=g.workerRoundsPerTask||{};for(const k of ['baselineP50','candidateP50','baselineP95','candidateP95']){if(!n(w[k])){console.error('missing numeric workerRoundsPerTask.'+k);process.exit(1)}}const cw=(d.candidate||{}).windowStart,ce=(d.candidate||{}).windowEnd,gw=g.window||{};if(gw.start!==cw||gw.end!==ce){console.error('guardrails.window is not the candidate arm window');process.exit(1)}console.log('guardrails block present and window-bound')"` ⇒ The A/B carrier carries an evaluated guardrails block bound to the candidate arm window, with numeric baseline/candidate for first-landing rate, worker rounds P50/P95, regression and human intervention per landed task — AC-973's own criterion then exits 0 instead of failing closed on a missing block. 〔执行轮复核 2026-12-12：本 worktree 实跑 exit=0，逐字打印 `guardrails block present and window-bound`；`node --test plugin/test/throughput-ab.test.mjs` 20/20 绿。⚠️ 判据命令的后半句「AC-973 的判据随之 exit 0」**未成立**——见下方 Evidence §3：块存在且已测量，但本候选窗口真的越了 2 条护栏线，逐字读数 `guardrails not satisfied: regressionPerLandedTask: +1.53pp > 1pp | humanInterventionPerLandedTask: +5.63pp > 1pp`。⛔ 未为换绿改阈值或改口径。〕

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红） 〔执行轮复核：谓词三态已实跑——合规载体 exit 0；删 `guardrails` 块 / `candidateP95=null` / 改 `guardrails.window.end` / `evaluated=false` / 删 `humanInterventionPerLandedTask` 五条负控各 exit 1 且各自具名（Evidence §2）。实现侧取假：把 `roundsPerTaskP50` 改成恒 null，单测 4 条转红（Evidence §4）。〕
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 〔执行轮复核：结论恰是「已有机制在管、缺半边」——生产者 `plugin/scripts/throughput-ab.ts` 就是那唯一机制（`grep -rn throughput-ab plugin/ packages/ scripts/` 只命中生产者/单测/refresh 例程），本次是**扩写这个生产者**，没有新建第二个载体、第二个 producer 或第二条 AC；基线 `workerRoundsPerTask` 直接复用冻结 artifact 的 `retry` 口径并把它做成 CONTROL。〕

## Evidence（执行轮，2026-12-12）

运行环境：任务 worktree `/home/yale/work/quay-worktrees/gap-meta-guardrailsblock`（分支 `task/gap-meta-guardrailsblock`，已 merge develop）。
载体由**新实现的生产者**按**主检出数据**生成（读生产载体、非 fixture）：
`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out <worktree>/.quay/throughput-ab.json`
（`--root` 用主检出是因为 worktree 里没有 `.quay/*.jsonl` 生产载体；`--out` 显式指向 worktree，⛔ 未向主检出写任何文件）

### 1) 载体里的 guardrails 块（逐字读数）

```
guardrails.evaluated = true            guardrails.satisfied = false
guardrails.window    = {"start":"2026-12-10T23:00:00.000Z","end":"2026-12-12T10:56:15.479Z"}
candidate.windowStart/End = 同上（逐字相等 ⇒ 护栏与主指标同一对臂）

firstLandingRate               baseline=0.638889 (36 landed∩dispatched)  candidate=0.690141 (71)
                               dropPp=-5.1252   ⇒ pass（首次落地率上升）
workerRoundsPerTask            baselineP50=1 candidateP50=1  increasePctP50=0
                               baselineP95=3 candidateP95=3  increasePctP95=0   ⇒ pass
regressionPerLandedTask        baseline=0.083333 (3/36)      candidate=0.098592 (7/71)
                               increasePp=+1.5259 ⇒ FAIL（> 1pp）
humanInterventionPerLandedTask baseline=0 (0/36)             candidate=0.056338 (4/71)
                               increasePp=+5.6338 ⇒ FAIL（> 1pp）

control.baselineWorkerRoundsReproduced = true
  recomputedFromCarriers = {roundsPerTaskP50:1, roundsPerTaskP95:3}
  artifact.retry         = {roundsPerTaskP50:1, roundsPerTaskP95:3}   ← 冻结 baseline 未被静默换掉
```

口径（写进载体 `guardrails.definitions`）：
- worker rounds/task = 窗口内每条 task 的非 reconstructed `worker-outcome` 记录数（与 `execution-throughput-profile.ts` 的 `retry.roundsPerTask*` 同口径），P50/P95 为点百分位；基线臂**重算后再与冻结 artifact 的 `retry` 对照**，不复现即 `guardrail-baseline-not-reproduced`。
- firstLandingRate = 该臂 accepted landed 中「恰好一轮 worker round 即落地」的占比，分母 = landed∩dispatched（无载体记录的 landed 任务被**排除并计数**，⛔ 不算作首次落地失败）。
- regressionPerLandedTask = 该臂 landed 中被**落地后回滚**（窗口内 `done→非done` 状态事件）的占比。
- humanInterventionPerLandedTask = 该臂 landed 中窗口内出现 `→needs-human` 事件的占比。
- 载体同时**披露**更锐利的 `taskIntroducedRed` 信号：baseline `{classified:14, hardRed:0, notEvaluated:14}` vs candidate `{classified:46, hardRed:13, exempt:33}`——冻结窗口里 14/14 都是 `verdict:not-evaluated`，**不可两臂对照**，因此它只作披露、不冒充护栏输入（硬规则 3b）。

### 2) 判据三态（谓词能取真、能取假，且失败原因互相可分）

在 `/tmp` 的载体副本上跑同一条判据（⛔ 未覆盖生产载体，未改判据）：

```
pass            exit=0  guardrails block present and window-bound
noguardrails    exit=1  carrier has no evaluated guardrails block
nullp95         exit=1  missing numeric workerRoundsPerTask.candidateP95
badwindow       exit=1  guardrails.window is not the candidate arm window
falseevaluated  exit=1  carrier has no evaluated guardrails block
missingHuman    exit=1  missing numeric baseline/candidate for humanInterventionPerLandedTask (null is not 0)
```

单测侧另有 (h)–(m) 六条新用例钉住同一条纪律：无载体 ⇒ 四个读数全 null（⛔ 不是 0）；有载体 ⇒ 两臂数值 + 窗口绑定 + control 复现；越线 ⇒ `evaluated:true, satisfied:false`（**测到了且违反** ≠ **测不到**）；control 不符 ⇒ `guardrail-baseline-not-reproduced`；载体被截断到冻结窗口之后 ⇒ `guardrail-carrier-not-covering-window`（旋转过的载体不是「测得 0」）；零事件窗口测到 0.0 而缺载体给 null。

### 3) AC-973 判据在本载体上的实跑（诚实读数，非绿）

```
$ node -e "<AC-973 criterion>"        # cwd = 本 worktree
guardrails not satisfied: regressionPerLandedTask: +1.53pp > 1pp | humanInterventionPerLandedTask: +5.63pp > 1pp
exit=1
```

⇒ 判据从「`carrier has no guardrails block`（缺块）」推进到「**块在、已测量、两条护栏越线**」。这是 GOAL-918 退出条件里真实存在的一处违反，⛔ 不得靠放宽阈值或改口径换绿（GOAL-918 body 逐字：「没有证据支持的实验以 maintain 结束，不通过降低验收换绿」）。本任务的产品是**让护栏可判定**，不是让护栏通过。

### 4) 实现侧取假（改坏实现时会红）

```
$ python: roundsPerTaskP50 → 恒 null         # 临时改动，随后 git checkout 还原
$ node --test plugin/test/throughput-ab.test.mjs
✖ (i) / ✖ (j) / ✖ (k) / ✖ (m)     tests 20 pass 16 fail 4
$ git checkout -- plugin/scripts/throughput-ab.ts && node --test plugin/test/throughput-ab.test.mjs
ℹ tests 20  pass 20  fail 0
```

### 5) 门禁

```
$ bash scripts/test.sh --for-task gap-meta-guardrailsblock --allow-thin     exit=0
$ node .../anti-drift-touches-check.ts --task gap-meta-guardrailsblock --worktree <wt> --merge-target develop
ANTI-DRIFT OK: task gap-meta-guardrailsblock — 2 actual file(s), all within declared Touches (3 glob(s))
$ tsc --noEmit -p tsconfig.json                                            exit=0
```

（首次 scoped 门 exit=3 = `PREBUILT_DIST_MISSING`；在本 worktree 跑完 `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist` 三条后重跑 exit=0。）

### 6) 生产面（待外部，不在本任务可观测范围内）

goal-driver 读的是**主检出**的 `.quay/throughput-ab.json`；本任务的写入面是 worktree（⛔ 未向主检出写文件）。主检出侧由 AC-971 的 `throughput-ab-refresh` 例程（quality driver，default-on，max_age 6h / interval 120m）在代码合入后自动重测并覆盖载体——那一刻同样的 `guardrails` 块才会出现在主检出里。可复跑的 unpark 检查（期望 `hasBlock:true,evaluated:true` 且窗口终点晚于 `2026-12-12T09:47:32.097Z`）：

```bash
cd /data/home/yale/work/quay && node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));const g=d.guardrails;console.log(JSON.stringify({hasBlock:!!g,evaluated:g&&g.evaluated,windowEnd:d.candidate&&d.candidate.windowEnd}))"
```

## Dark Axis
- 该轴仍暗,理由: 本改动只在既有生产者里新增一段只读 carrier 读数（读 `.quay/*.jsonl` + 冻结 artifact，不新增模块间 import 边、不新增包依赖），L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-guardrailsblock.md`