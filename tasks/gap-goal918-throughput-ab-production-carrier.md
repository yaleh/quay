---
id: gap-goal918-throughput-ab-production-carrier
title: GOAL-918 主指标 A/B 生产载体：AC-957 冻结基线 + ≥10 落地候选窗的 accepted landed tasks/h 与
  bootstrap CI
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: "node --test plugin/test/throughput-ab.test.mjs && cd
    /data/home/yale/work/quay && node -e \"const fs=require('fs');const
    p='.quay/throughput-ab.json';if(!fs.existsSync(p)){console.error('no
    throughput A/B carrier');process.exit(1)};const
    d=JSON.parse(fs.readFileSync(p,'utf8'));const
    b=d&&d.baseline,c=d&&d.candidate,s=d&&d.bootstrap;if(!b||!c||!s){console.er\
    ror('carrier lacks baseline/candidate/bootstrap');process.exit(1)};const
    num=v=>typeof
    v==='number'&&Number.isFinite(v);if(!num(b.acceptedLandedTasksPerHour)||!nu\
    m(c.acceptedLandedTasksPerHour)){console.error('an arm lacks
    acceptedLandedTasksPerHour');process.exit(1)};if(!Number.isInteger(c.landed\
    Tasks)||c.landedTasks<10){console.error('candidate sample too small:
    '+c.landedTasks);process.exit(1)};if(!num(s.ciLow)||!(s.ciLow>0)){console.e\
    rror('improvement CI lower bound not > 0:
    '+JSON.stringify(s));process.exit(1)};console.log(JSON.stringify({baseline:\
    b.acceptedLandedTasksPerHour,candidate:c.acceptedLandedTasksPerHour,ciLow:s\
    .ciLow,landedTasks:c.landedTasks}))\""
goal_ac: AC-968
---
## Proposal

GOAL-918 的主指标是「通过完整验收后落到目标分支的 tasks/h」。它的生产载体今天不存在：AC-968 的判据读 `.quay/throughput-ab.json`，要求 `baseline.acceptedLandedTasksPerHour`、`candidate.acceptedLandedTasksPerHour`、整数 `candidate.landedTasks >= 10`、`bootstrap.ciLow > 0`，而全仓没有任何脚本写这个文件（2026-12-11T02:25Z 实跑 AC-968 判据：`no throughput A/B carrier`，exit 1）。

零件已经齐了，缺的是把它们接成一个双臂读数：`plugin/scripts/execution-throughput-profile.ts`（AC-957，done）定义了口径（accepted landed = 目标分支窗口内 done-flip 提交 `tasks: 翻 <id> done…` 的 distinct task id），导出的 `readGitExtract()` 返回 `LandedCommit{sha,iso,subject,taskId}`，自带落地时刻；冻结基线在 `docs/analysis/execution-throughput-profile-72h.json`：quay = 36 accepted / 72h = 0.5 tasks/h，窗口 `2026-12-07T23:00:00Z → 2026-12-10T23:00:00Z`。缺的是「变更后的候选窗 + 差值 bootstrap」。

<!-- dedup-ref -->机制去重：`grep -rl '^goal_ac: AC-968' tasks/` = 0。相邻但不同机制：`gap-exec-profile-72h-critical-path`（done）只产出冻结基线与阶段画像，本任务把它当基线臂消费、不重推口径；`gap-goal918-exit-conditions-combined-heading-unreadable`（needs-human）只改 GOAL-918 body 的标题结构；`gap-goal918-achieved-requires-done-carrier`（AC-967）改 goal-driver 的 achieved 载体闸，均不产 A/B carrier。粒度工具 `task-granularity-advice.ts` 对下列 Touches 返回 `peers: []`。

候选窗必须在读数前固定：起点 = develop 上第一条 task 文件携带 `goal_ac: AC-9[5-6][0-9]` 的 done-flip 提交时刻（变更锚点，机械可派生，⛔ 不手挑），终点 = 读数时刻；两臂窗口起止逐字写进 carrier。`landedTasks >= 10` 只作为样本下限检查，⛔ 不允许「凑够 10 个就截止」——那会让窗口由结果选择。

## Plan

1. 新建 `plugin/scripts/throughput-ab.ts`：import `execution-throughput-profile.ts` 的 `readGitExtract()`（复用唯一口径，⛔ 不复制 done-flip 解析）与 `sha256Hex()`；读 `docs/analysis/execution-throughput-profile-72h.json` 的 quay 项作为**冻结基线臂**。
2. 基线控制（可证假）：在同一窗口 `2026-12-07T23:00:00Z→2026-12-10T23:00:00Z` 从 git 重算 distinct accepted landed = 36、72h ⇒ 0.5 tasks/h，必须与 artifact 逐字相等；不等 ⇒ carrier 写 `evaluated:false` + `reason:"baseline-not-reproduced"`，⛔ 不静默换基线。重算同时给出 bootstrap 需要的落地时刻。
3. 候选臂：以变更锚点为 start、读数时刻为 end（半开区间），同口径算 distinct accepted landed、窗口小时数与 `acceptedLandedTasksPerHour`；窗口起止、锚点任务 id、读数时刻逐字记录。
4. bootstrap：确定性种子 PRNG（⛔ 不用 `Math.random`），B=10000，两臂各自对落地集合有放回重采样、统计量 = 每小时速率差，输出 `bootstrap:{method, iterations, seed, ciLow, ciHigh, pointEstimate}`；同输入同 seed 必须重放出同一 `ciLow`。
5. 复杂度块：changed-lines / Touches 数 / test tier 三轴分桶，基线桶取自冻结 artifact、候选桶同口径计算，n<5 标 `insufficientSample:true` 且不跨桶外推；同时记录 `pointEstimate` 与相对提升（GOAL-918 退出条件要 +10%，AC-968 的硬门是 ciLow>0）。
6. 写入主检出的 `.quay/throughput-ab.json`（显式 `--out`；⛔ 默认 cwd 会落到 worktree 副本，goal-driver 读不到），并把该运行时载体加入 `.gitignore`。
7. 新脚本在 `plugin/scripts/capability-catalog-declarations.json` 补 QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER 六表条目（catalog registration 正本），并新建 `plugin/test/throughput-ab.test.mjs`。
8. 测试五臂：(a) 两臂可读 ⇒ `evaluated:true` 且同 seed 复现 ciLow；(b) 基线 artifact 缺失；(c) 基线重算与 artifact 不等；(d) 候选 n<10；(e) carrier/artifact 损坏。每条不可读输入都必须给 `evaluated:false` + 具名 reason，且**不得**写成 0 或缺字段的「成功形」（硬规则 3b）；另加一条已知为真的样本做谓词正控（硬规则 2）。

## Artifacts and controls

- `plugin/scripts/throughput-ab.ts`：唯一 producer；口径来自 `execution-throughput-profile.ts` 的导出，不二次定义 accepted landed。
- `plugin/test/throughput-ab.test.mjs`：上列五臂 + 谓词正控。
- `.quay/throughput-ab.json`：AC-968 读的生产载体（gitignore 的运行时文件，不是提交物）。
- 控制：冻结基线重算是真可证假的控制（36/0.5 对不上就 fail-closed）；候选窗起点由 git 派生并逐字记录；bootstrap seed 记录在 carrier 里，重放可复现。

## AC

- [x] `node --test plugin/test/throughput-ab.test.mjs` exit 0；Plan 步骤 8 的 (a)–(e) 五臂各有独立断言，含「缺失/损坏不得读成 0」与「同 seed 重跑 ciLow 相同」。
- [x] 基线控制成立：`2026-12-07T23:00:00Z→2026-12-10T23:00:00Z` 从 git 重算 quay 的 accepted landed = 36、72h ⇒ 0.5 tasks/h，与 `docs/analysis/execution-throughput-profile-72h.json` 相等；不等时 `evaluated:false` 且 `reason:"baseline-not-reproduced"`。
- [x] 真实运行写出主检出的 `.quay/throughput-ab.json`，含两臂窗口逐字起止、`baseline.acceptedLandedTasksPerHour`、`candidate.acceptedLandedTasksPerHour`、整数 `candidate.landedTasks`、`bootstrap.ciLow`、`bootstrap.seed`、`bootstrap.iterations`、`evaluated`。
- [x] AC-968 的判据命令在主检出 exit 0（收口门）：`cd /data/home/yale/work/quay && node -e "const fs=require('fs');const p='.quay/throughput-ab.json';if(!fs.existsSync(p)){console.error('no throughput A/B carrier');process.exit(1)};const d=JSON.parse(fs.readFileSync(p,'utf8'));const b=d&&d.baseline,c=d&&d.candidate,s=d&&d.bootstrap;if(!b||!c||!s){console.error('carrier lacks baseline/candidate/bootstrap');process.exit(1)};const num=v=>typeof v==='number'&&Number.isFinite(v);if(!num(b.acceptedLandedTasksPerHour)||!num(c.acceptedLandedTasksPerHour)){console.error('an arm lacks acceptedLandedTasksPerHour');process.exit(1)};if(!Number.isInteger(c.landedTasks)||c.landedTasks<10){console.error('candidate sample too small: '+c.landedTasks);process.exit(1)};if(!num(s.ciLow)||!(s.ciLow>0)){console.error('improvement CI lower bound not > 0: '+JSON.stringify(s));process.exit(1)};console.log(JSON.stringify({baseline:b.acceptedLandedTasksPerHour,candidate:c.acceptedLandedTasksPerHour,ciLow:s.ciLow,landedTasks:c.landedTasks}))"`。
- [x] 复杂度块按 changed-lines / Touches / test tier 分桶，n<5 标 `insufficientSample:true` 且不跨桶外推；`pointEstimate` 与相对提升逐字记录。

## DoD

生产读数，不是 fixture：在**主检出** `/data/home/yale/work/quay` 跑 producer，`.quay/throughput-ab.json` 被 AC-968 判据读到并 exit 0（baseline 0.5、candidate `landedTasks>=10`、`ciLow>0` 逐字可复核）；只提交脚本与测试不算落地。

⚠️ 时间门与停泊：候选窗要求变更锚点之后已累积 ≥10 个完整验收落地。若执行时不足 10 个，carrier 必须写 `evaluated:false` + `reason`（含 `candidate.landedTasks` 实数），执行者不得伪造窗口、不得把缺失补零；本轮以 not-landed 结束，等落地累积后重跑（unpark = producer 命令 + AC-968 判据命令，均在主检出执行）。判据 exit 0 之后才可勾掉 AC-968 那条。

## Evidence (2026-12-11, worktree commit 22e7e29db)

- AC1: `node --test plugin/test/throughput-ab.test.mjs` ⇒ `tests 12 | pass 12 | fail 0`。臂 (a) 断言 `evaluated:true` + 控制复现 36/0.5 + 同 seed 两次 `ciLow` 逐字相等（不同 seed 不等）；(b) `baseline-artifact-missing`、(c) `baseline-not-reproduced`（count 面与 rate 面各一）、(d) `candidate-sample-too-small`（`landedTasks=9` 实数，非 0）、(e) `baseline-artifact-corrupt` 各有独立断言，且每个不可读面都断言为 `null` 而非 0；谓词正控两枚：`goal_ac` FRONTMATTER 谓词对已知真/已知假样本、`readObjectsAt` 对已知真 blob 读到 / 缺失路径为 `null`（不是空串）。
- AC2: 主检出 carrier `baseline.control = {reproduced:true, recomputedAcceptedLandedTasks:36, recomputedTasksPerHour:0.5, tolerance:1e-9}`，与 artifact `36 / 0.5` 相等；不等路径由上述 (c) 断言（两种不等面）。
- AC3: `/data/home/yale/work/quay/.quay/throughput-ab.json`（38191 bytes，`generatedAt=2026-12-11T02:52:43.898Z`）：baseline window `2026-12-07T23:00:00.000Z→2026-12-10T23:00:00.000Z`（72h，`baseline.acceptedLandedTasksPerHour=0.5`，landedTasks=36）；candidate window `2026-12-07T02:06:01.000Z→2026-12-11T02:52:10.582Z`（96.76932833333333h，锚点 `gap-meta-routinewatchdogms` @ `e61f18fe985878dd5b52f6ef8e3adedb0e34c676`，机械派生），`candidate.acceptedLandedTasksPerHour=0.8473759342168973`，`candidate.landedTasks=82`（整数），`bootstrap={method:"seeded-poisson-count-bootstrap-difference-of-rates", iterations:10000, seed:91820261211, ciLow:0.09870095518270594, ciHigh:0.5928271324599554, pointEstimate:0.3473759342168973}`，`evaluated:true`。
- AC4: 主检出重跑 AC-968 判据命令 ⇒ stdout `{"baseline":0.5,"candidate":0.8473759342168973,"ciLow":0.09870095518270594,"landedTasks":82}`，exit 0。
- AC5: carrier `complexity.candidate.buckets` = changedLines `0-50=10 / 51-200=13 / >200=54`，touches `1-3=24 / 4-8=27 / >8=26`，testTier `none=12 / unit=64 / e2e=1`（e2e 桶 `insufficientSample:true`、`stats:null`——n<5 不渲染统计、不跨桶外推）；`complexity.baseline.buckets` 逐字取自冻结 artifact（9 桶）；`pointEstimate=0.3473759342168973`，`relativeImprovement=0.6947518684337946`，`goal918ExitThreshold=0.1`，`meetsGoal918ExitThreshold=true`。

## Dark-axis (ADR-007)

- L_D import-graph-check (worktree HEAD 22e7e29db, 2026-12-11): files=672 edges=1972 valueSccs=0 typeSccs=0 reverseEdges=0 — 新模块是四个既有模块（execution-throughput-profile / dist-stats / touches-parser / gate-script-base）的叶子消费者，除测试外无人 import 它，未新增任何 value/type 环或反向边；`PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0`。
- L_G archguard: 该轴仍暗,理由: archguard 把 plugin/scripts 当单个 (root) 包、不解析其内部文件依赖与重复抽象，故对本变更（改动全部落在 plugin/scripts + 一个 test + 一个 declarations JSON）没有输入；它在此处返回的「无环/无重复」与「未评估」同形（gap-arch-coverage-self-report 已证），故不伪造为该轴的读数。

## Touches

- plugin/scripts/throughput-ab.ts (new)
- plugin/test/throughput-ab.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- .gitignore
- tasks/gap-goal918-throughput-ab-production-carrier.md
