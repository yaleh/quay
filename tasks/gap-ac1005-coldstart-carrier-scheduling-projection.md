---
id: gap-ac1005-coldstart-carrier-scheduling-projection
title: 生产载体没有 scheduling 块：在既有 cold-start 生产者里投影每个 workspace 自己的 drain /
  recentFirst / antiStarvation 读数，并与机制载体逐字段对账（AC-1005）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1005
---
## Proposal

AC-1005（GOAL-920，active，2026-12-20 激活）要求生产载体 `.quay/report-goal-920-coldstart.json` 声明 `scheduling.workspaces[]`（≥2 个 workspace，每个带 `root` + `warmupRunId` 与 `drain` / `recentFirst` / `antiStarvation` 三块），判据再打开每个 workspace **自己**的 `.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}` **重算**并逐字段对账。

今天它在生产仓根读 **exit 3（not-evaluated）** —— 不是 pass，也不是 red：载体根本没有这个键。

```
$ node -e 'const d=require("./.quay/report-goal-920-coldstart.json");console.log(Object.keys(d).join(","));console.log("scheduling" in d)'
schema,goal,generatedAt,producerBinding,benchmark,warmup,partialAccess,report,runs,evaluated,reason
false
```

**缺的不是能力，是投影。** 机制侧今天就产出这三块，且在真实机制载体上本来就是绿的（`.quay/coldstart/scale-c4/ws-a` 与 `ws-b`，2026-12-19 的实测）：

- `run.json`：`rounds=4`、每轮 `completed=40`（⇒ `idleRounds=0`）、`totals.completed=160 = snapshot.counts.eligible`、`state=completed`、`terminalReason=snapshot-drained`、`totals.deferred=0`；
- `snapshot.json`：`order` 160 项，与 `taskUpdatedAt desc, identity asc` 重排逐位相等（`inversions=0`）；`targets` 160 项，`String(taskUpdatedAt)` 去重 = 2（ws-a：`1797705392314.7224`×14 / `1797705392313.7224`×26；ws-b：…324×22 / …323×18）；
- `journal.jsonl`：160/160 个 target 都有 `attempt-start`（`unattempted=0`），且冻结顺序末位被尝试。

生产者 `plugin/scripts/coldstart-warmup-carrier.ts` 已经把这些读数**读进来**用了（`readRunWorkspaces`，:398；`warmup.workspaces` 投影，:919），只是没有把调度读数投影出去。所以本任务是在既有生产者里加一段派生投影，并用测试钉死「声明 = 机制重算」。⛔ 不新建第二个生产者与并行载体；⛔ 不改 AC-1005 的判据（它是正本）；⛔ 不写 goal store、不翻任何 GOAL/AC 状态。

<!-- dedup-ref --> 本轮 dedup（机制维度）：`task-granularity-advice --touches plugin/scripts/coldstart-warmup-carrier.ts --touches plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ `peers: []` / `mentions: []`；已 done 的同族 `gap-meta-coldstart-warmup-carrier` / `-2`（造生产者、真跑一次）、`gap-meta-coldstart-carrier-standby-routine-missing`（例程登记）、`gap-ac1002-coldstart-carrier-consumer-freshness-guard`（消费者守卫）都不投影 `scheduling`；提案 `gap-goal920-exit-condition5-drain-recent-first-anti-starvation-uncovered`（superseded）逐字给出的判据已被 AC-1005 采纳，本任务是那个判据的实现落点。

## Plan

**P1 投影（`ColdstartCarrier` 增加 `scheduling`）。** 以每个 workspace **自己的** warmup 载体为源，在 `runColdstartCarrier` 收尾（carrier 已构造处，:896–937）投影：

```
scheduling: {
  arm, concurrency, batchSize,                  // 自述：这份读数来自哪一次 coordination（不参与判据）
  workspaces: [{
    name, root, warmupRunId,
    drain:          { rounds, idleRounds, eligible, completed, state, terminalReason },
    recentFirst:    { orderLength, inversions, distinctUpdatedAt },
    antiStarvation: { targets, attempted, unattempted, maxFirstAttemptRound, lastOrderAttempted, deferredTotal }
  }]
}
```

**字段语义必须与 AC-1005 判据的重算逐字一致**（判据正本是 `goals/AC-1005-*.md` 的 `criterion`，动手前先读它，⛔ 不要凭本段落反推）：`rounds = run.rounds.length`；`idleRounds = run.rounds.filter(x => Number(x.completed) === 0).length`；`eligible = snapshot.counts.eligible`；`completed = run.totals.completed + snapshot.counts.completedFromManifest`；`state = run.state`；`terminalReason = run.terminalReason`；`orderLength = snapshot.order.length`；`inversions` = `snapshot.order` 与 targets 按 `(Number(taskUpdatedAt) desc, identity asc)` 重排后**逐位置**不相等的个数（长度不等 ⇒ -1）；`distinctUpdatedAt = new Set(targets.map(t => String(t.taskUpdatedAt))).size`；`targets = snapshot.targets.length`；`attempted` = `snapshot.order` 中「存在 `attempt-start` 且其 `at` 落在某个 `round.startedAt..endedAt` 窗口内」的 identity 去重数；`unattempted = targets - attempted`；`maxFirstAttemptRound` = 这些 identity 各自首次被尝试的轮 index 的最大值（无 ⇒ -1）；`lastOrderAttempted = order[order.length-1] ∈ attempted`；`deferredTotal = run.totals.deferred`。任何一格与重算不等，判据即 exit 1 并逐条点名。

**轮次归属要读 journal 的 `attempt-start` 记录本身**（判据就是这么算的）。⚠️ `foldWarmupJournal` 只给每 identity 的计数、不给 `at`，所以不要用 `foldWarmupJournal` 推 `maxFirstAttemptRound`；直接解析 `journal.jsonl` 的 `attempt-start` 行即可（这不是第二个 drain 实现，只是同一账本的读取）。

**P2 投影哪一次 coordination —— 可解释的选择，不是拼凑。** 判据对**列表里每一个** workspace 都要求 `drain.rounds >= 2`；默认一次全量 run 里 c=16 的 scale 臂（160 sections / 160 窗口）**一轮就抽干**，列进去必红。已实测满足的是**最低并发 scale 臂**（c=4 ⇔ 4 轮 × 40 项），即 `scheduling.arm = scale`、`concurrency = 该臂并发`、2 个 workspace（`ws-a`、`ws-b`）。若该臂没有运行（如 `--no-scale-runs`）或可用 workspace < 2，**如实少报并让 `evaluated:false` 具名**（判据会读 not-evaluated）；⛔ 不把不满足性质的 workspace 拼进列表来凑数。

**P3 让顺序检查可证伪（修 fixture，⛔ 不修判据）。** `distinctUpdatedAt >= 2` 是对账的一部分；fixture 的 task 文件若落在同一毫秒就会塌成 1 个值，使「newest-first 排序检查」恒真。在 `writeFixtureWorkspace` 里给 task 文件**显式错开 mtime**（`fs.utimesSync`，或按批错开），让 `distinctUpdatedAt >= 2` 由 fixture 保证。⛔ 不把 `distinctUpdatedAt` 写死成常量、⛔ 不改判据。

**P4 测试（`plugin/test/coldstart-warmup-carrier.test.mjs`）新增臂**，全部复用现有 harness（`controlledDrainCallFn` + `reportCall`，零模型成本）：

1. 真跑一次后，从 `goals/AC-1005-*.md` **读出** criterion（⛔ 本文件不重打判据），在载体所在树执行 ⇒ **exit 0**；并断言 `scheduling.workspaces.length === 2` 且每块等于按 P1 语义从机制载体重算出的值；
2. **派生而非常量**：同一 harness 用两组不同 `scaleSectionsPerWorkspace`（如 80 与 120，`concurrency: 4`）各跑一次 ⇒ `drain.rounds` 分别 = 2 与 3，且各自等于该 workspace 自己 `run.json` 的 `rounds.length`；
3. **取假矩阵**（每臂都使 judge 非 0，且 stderr 具名）：只改载体声明的某个数字（如 `drain.rounds + 1`）而机制载体不动 ⇒ exit 1；机制侧注入一个空转轮（`round.completed = 0`）且载体如实跟随 ⇒ exit 1（连续 drain 不成立）；互换 `snapshot.order` 两个位置 ⇒ exit 1（`inversions > 0`）；抹掉冻结顺序末位 identity 的 `attempt-start` ⇒ exit 1（尾部饥饿）；删掉 `scheduling` ⇒ exit 3；
4. 现有 A–G 臂保持绿（尤其 G：真跑后 `git status --porcelain` 为空）。

**P5 落地路径。** 代码与测试进任务 worktree；载体是 workspace-local 的 gitignored 运行时态，worktree 里 `--run --root .` 只写 worktree 的 `.quay/report-goal-920-coldstart.json`（`git status` 仍干净）。生产仓根的那份由已装配的 `coldstart-carrier-routine`（demand = 某个 `goals/*.md` criterion 读该路径；interval 缺省 1440m）在合入后的下一 due 轮刷新 —— 那是 AC4（待外部）。

## AC

- [x] `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0；输出须含 P4 新增的各臂（判据从 goal 记录读出、两组规模的 `drain.rounds` 分别为 2/3、四条反例臂各非 0、删 `scheduling` ⇒ 3），并把 tests/pass/fail 计数与臂名贴进 Evidence
- [x] 真跑端到端（worktree 根）：`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --interval-minutes 60` ⇒ exit 0；随后**用 AC-1005 自己的判据**（从 `goals/AC-1005-*.md` frontmatter 读出执行，⛔ 不重打）在同一 cwd 上 ⇒ exit 0：`node -e 'const fs=require("fs"),cp=require("child_process"),yaml=require("yaml");const f=fs.readdirSync("goals").find(n=>n.startsWith("AC-1005-"));if(!f){console.error("no AC-1005 record in goals/");process.exit(3)}const src=fs.readFileSync("goals/"+f,"utf8");const fm=yaml.parse(src.slice(3,src.indexOf("---",3)));if(typeof fm.criterion!=="string"){console.error("AC-1005 carries no criterion");process.exit(3)}const r=cp.spawnSync(fm.criterion,{cwd:process.cwd(),shell:true,encoding:"utf8"});process.stdout.write(r.stdout||"");process.stderr.write(r.stderr||"");process.exit(r.status===null?1:r.status)'`
- [x] 反例矩阵可复现（对同一真跑载体）：把载体与它点名的机制载体拷进临时根，逐臂变异后判据分别 exit 1 / exit 3 —— ① 只改载体声明的 `drain.rounds`（机制不动）⇒ 1；② 机制 `run.json` 注入 `completed=0` 的轮 ⇒ 1；③ 互换 `snapshot.order` 两个位置 ⇒ 1；④ 去掉 `order` 末位的 `attempt-start` ⇒ 1；⑤ 删掉 `scheduling` ⇒ 3；贴每臂的 exit 与 stderr 首句
- [ ] 生产载体在合入后的下一 due 轮由 `coldstart-carrier-routine` 刷新后，仓根 `.quay/report-goal-920-coldstart.json` 含 `scheduling.workspaces[]`（≥2 个 workspace，每个带 root + warmupRunId 与三块读数）且同一判据在仓根 exit 0（待外部）

## DoD

- 生产载体在生产仓根上由机制（`coldstart-carrier-routine`，下一次 due 轮）刷新后真的带 `scheduling`，且 AC-1005 判据在那里 exit 0 —— 不是「测试里造过一份」。
- 投影是**派生量**：两组不同 fixture 规模给出不同的 `drain.rounds`，且都等于各自机制载体的 `rounds.length`；机制载体改一格而载体声明不动 ⇒ 判据红（判读不恒真）。
- 顺序检查**可证伪**：fixture 的 `distinctUpdatedAt >= 2`，因此互换 `snapshot.order` 两个位置必然使它红。
- **零第二实现**：`plugin/scripts/coldstart-warmup-carrier.ts` 仍是唯一生产者，未新增脚本、未新增载体路径；真跑后 `git status --porcelain` 为空（现有 arm G 钉死）。
- 每条实跑命令、退出码与 stdout/stderr 摘要贴进 Evidence，而不是「应该会通过」。

## Evidence

代码分支 `task/gap-ac1005-coldstart-carrier-scheduling-projection`（worktree `/data/home/yale/work/quay-worktrees/gap-ac1005-coldstart-carrier-scheduling-projection`），提交 `4033e3a61`（投影 + 测试）+ `f6bfaceb8`（fixture 顺序修正）。全部命令在该 worktree 根执行。

**AC1 — 套件入口。** `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ **exit 0**；`ℹ tests 10 / ℹ pass 10 / ℹ fail 0`（`duration_ms` 16910）。臂名逐条：A 真协议读数成立；B replayed seam 无法读成 actual Claude map/reduce；C 任务自身 AC 由生产形状满足且每个必需读数取假必红；D AC-994 判据同载体一致 + 生产者新鲜度守卫；E 生产者身份=文件内容；F 坏 run 不覆盖上一份诚实载体；G 真跑不留下未跟踪路径；**H (AC-1005)** 投影与每个 workspace 自己的机制载体逐字段对账且其判据 exit 0；**I (AC-1005)** 派生而非常量（80/120 sections ⇒ `drain.rounds` 2/3，各自等于本 workspace `run.json` 的 `rounds.length`）；**J (AC-1005)** 四条反例臂各 exit 1（声明偏移 / 空转轮 / 位置互换 / 尾部未尝试）+ 删 `scheduling` ⇒ exit 3。
（首次运行 exit 3 是 `PREBUILT_DIST_MISSING`：新 worktree 无 `packages/*/dist`；按 `scripts/test.sh` 提示跑 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 后重跑 ⇒ 0。）

**AC2 — 真跑端到端（worktree 根）+ AC-1005 自己的判据。**
`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --interval-minutes 60` ⇒ **exit 0**，stdout `coldstart carrier evaluated: …/.quay/report-goal-920-coldstart.json`。
载体读数（`.quay/report-goal-920-coldstart.json`，`evaluated:true`）：`scheduling.arm=scale`、`concurrency=4`、`workspaces.length=2`、`reasons=[]`；`c4-a`/`c4-b` 各 `drain.rounds=4,idleRounds=0,eligible=160,completed=160,state=completed,terminalReason=snapshot-drained`、`recentFirst.orderLength=160,inversions=0,distinctUpdatedAt=40`、`antiStarvation.targets=160,attempted=160,unattempted=0,maxFirstAttemptRound=3,lastOrderAttempted=true,deferredTotal=0`；`report.modelCalls=2,actualClaudeMapReduce=true,citationsValidated=true`。
随后**从 `goals/AC-1005-*.md` frontmatter 读出 criterion 原样执行**（同一 cwd）⇒ stdout `{"workspaces":2}`，**exit 0**。

**AC2 的失败史与归因（如实记录，不当作运气）。** 修 fixture 顺序之前，同一命令 10 次里 9 次 exit 1，唯一一次 report 臂通过的是并发 `refresh-worktree-quay` 把 `prod-b` 的 store 覆盖掉（`remainingEligible=24`）⇒ 仍 exit 1；其余全部 `report model call reduce:L1:0 failed … CITATION_UNKNOWN: claimId "30776ddd5dd06bd37490d4"`（稳定复现）。A/B 归因（同 worktree、同命令，`git show develop:plugin/scripts/coldstart-warmup-carrier.ts` 落临时文件 + 显式 `main()` 调用）⇒ **develop 版本 exit 0**；两者唯一行为差异是 fixture 的 mtime 顺序：我原先把 newest-first 反成 identity 逆序，改了 report reduce 的输入顺序，模型稳定回一个截断 claimId。改为「新→旧按 identity 正序」后 ⇒ exit 0。该方向约束已写进 `writeFixtureWorkspace` 的注释（⛔ 不许再反转）。

**AC3 — 反例矩阵（同一真跑载体）。** 载体 + 它点名的机制载体拷进 `/tmp` 后逐臂变异（②③④ 用生产者自己的 `projectSchedulingWorkspace` 从**变异后的机制载体**重算声明，使「声明」与「重算」一致 ⇒ 红只能来自性质本身）：
```
control (untampered real-run carrier)   exit=0
① carrier drain.rounds +1 (mechanism untouched)
   exit=1  UNMET: c4-a: carrier drain.rounds=5 disagrees with mechanism 4
② mechanism run.rounds[0].completed=0 (declaration follows)
   exit=1  UNMET: c4-a: 1 idle round(s) — that is a stall, not a continuous drain | c4-b: 1 idle round(s) — …
③ mechanism snapshot.order[0]<->[1] (declaration follows)
   exit=1  UNMET: c4-a: 2 position(s) disagree with newest-first — recent-first is violated | c4-b: 2 position(s) …
④ mechanism journal: tail identity's attempt-start removed (declaration follows)
   exit=1  UNMET: c4-a: 1 target(s) never attempted — starved | c4-a: the tail of the frozen order was never attempted — anti-starvation is not proven | c4-b: …
⑤ carrier carries no scheduling block
   exit=3  NOT-EVALUATED: carrier declares no scheduling block — drain/order/starvation readings are unmeasured
```

**DoD 4（零第二实现 / 真跑不脏树）。** 仓库里仍只有 `plugin/scripts/coldstart-warmup-carrier.ts` 一个生产者，未新增脚本、未新增载体路径；真跑结束后 `git status --porcelain` **无输出**（载体与 fixture 树都在根 `.gitignore` 的 `**/.quay/report-goal-920-coldstart.json` + `**/.quay/coldstart/` 下）。`scheduling` 的读数全部来自机制载体（`run.json`/`snapshot.json`/`journal.jsonl`），`attempted` 是按 identity 计数而非读 count 字段。

**落地序列（worktree 内，提交 `dccc314f7` / `943d441b0` 两次 develop 合并后）。** `git merge --no-edit develop` ⇒ exit 0；`registry-bare-filename-scan.ts --check --root <WT>` ⇒ `PASS … none in dead set (after=15)`（exit 0）；`bash <WT>/scripts/test.sh --for-task gap-ac1005-coldstart-carrier-scheduling-projection --allow-thin` ⇒ **exit 0**（`tests 10 / pass 10 / fail 0`，19000ms，dist 在合并后重建）；`worker-driver.ts --write-scoped-gate-cache` ⇒ 已写（`developSha=e43ad4d9…`；实测树与它的差额只是 `tasks/gap-ac1010-*.md` 的一行写入，无代码面）；`anti-drift-touches-check.ts` ⇒ `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches`；`fan-in-ac-completion-gate.ts` ⇒ `剩余未勾 1 项均为（待外部）/外层验证——可翻 done`。

**AC4 未勾（待外部）**：仓根 `.quay/report-goal-920-coldstart.json` 的刷新要等 `coldstart-carrier-routine` 在合入后的下一 due 轮执行；此刻仓根那份仍是 2026-12-19T18:36:32Z 的旧载体（无 `scheduling`）。

## Touches

- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/test/coldstart-warmup-carrier.test.mjs`
- `tasks/gap-ac1005-coldstart-carrier-scheduling-projection.md`

## ADR-007 dark axis

- L_G：该轴仍暗,理由:本任务只在既有 plugin 脚本内新增派生投影与测试（新增 import 全部是该模块的既有导出），未新增模块、依赖边或载体路径，archguard 的 L_D/L_G 读数对本 diff 无增量，故未跑 instrumentation；这是有意的范围选择，不是漏测。
