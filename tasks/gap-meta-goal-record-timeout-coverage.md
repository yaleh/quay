---
id: gap-meta-goal-record-timeout-coverage
title: AC-985 的期限覆盖门按字面 `node --test` 匹配 ⇒ 最贵的判据 AC-987（嵌套重跑全部 achieved 判据）无
  record timeoutMs，连续 9 轮被 60000ms 默认值杀掉而门仍绿
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-987
---
## Finding
AC-987 has been not-evaluated (cause: timeout) for 9 consecutive rounds while AC-985 — the guard that forbids handing a measurement to an undeclared deadline — reads pass, because its predicate matches only criteria containing the literal `node --test` and AC-987 spawns `node -e` + `bash -c` instead. The repair task that declared timeoutMs across the record set (gap-goal918-ac-record-timeoutms) is done, yet AC-987 was outside its scope for the same reason, so the coverage hole survived the repair.

本轮读数（divergences[5].repeatCount）= `8`，采于 2026-12-15T16:43:56Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-record-timeout-coverage`（立案前已搜既有任务，无人认领）。

**根因（2026-12-16 实现轮实测：比立案时写的「无 record timeoutMs」更深一层）**：AC-987 的 criterion 不是「跑得慢」，而是**无限自递归**。它的作用域谓词是「achieved ∧ criterion 含 `guardrails` ∧ 含 `.quay/throughput-ab.json`」，而它**自己的正文同时含这两个 token**（它读的正是 `contradictedAchieved` 这个字段）⇒ 它把自己选进候选集，再用 `bash -c` 重跑自己 ⇒ 每层再派生一层。实测（主检出，`ps -o pid,ppid,etime` 父子链）：同一条 criterion 曾嵌套 **≥9 层**、**59 分钟**仍未终止；一层都跑不完，所以每轮只能被 60000ms 默认期限读成 `not-evaluated(timeout)`。⇒ **只给 record 加一个更大的 timeoutMs 只会让它挂更久，不会产生判决**——这正是本任务 AC 第二条臂（去嵌套）存在的理由。

生产者侧早有这条结构性排除：`plugin/scripts/throughput-ab.ts` 的 `selectContradictedAchievedCandidates` 明确排除「criterion 点名 `contradictedAchieved`」的记录（注释逐字：*A criterion that READS the field this reading produces is downstream of it and can never be an input to it — that is the structural exclusion below, not an id special-case*）。**缺的是判据这一半**——判据是生产者候选集谓词的滞后副本（硬规则 5b：同一个判据的两处实现）。⇒ 修法是让判据与生产者应用**同一条**排除，⛔ 不是新建机制。

## AC
- [x] `node -e "const fs=require('fs');const dir='goals';const f=fs.readdirSync(dir).filter(x=>x.indexOf('AC-987-')===0)[0];if(!f){console.error('carrier not evaluated — AC-987 record absent');process.exit(3)}const t=fs.readFileSync(dir+'/'+f,'utf8');const tm=(t.match(/^timeoutMs: ([0-9]+)$/m)||[])[1];const nests=/spawnSync\('bash'/.test(t)&&/goal show/.test(t);const ok=(tm!==undefined&&Number(tm)>60000)||!nests;if(!ok){console.error('AC-987 still exceeds the 60000ms gate default with no deadline of its own: timeoutMs='+JSON.stringify(tm)+' while its criterion still re-runs every achieved AC criterion through a nested spawn — 9 consecutive rounds unmeasured');process.exit(1)}console.log(JSON.stringify({timeoutMs:tm===undefined?null:Number(tm),stillNests:nests}))"` ⇒ AC-987 reaches a definite verdict instead of exit 3: either its record declares a timeoutMs above the 60000ms default it has been dying at, or the criterion stops re-running other ACs' criteria and reads goalOutcome.contradictedAchieved from the carrier directly.

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 实现轮读数（2026-12-16，worktree `/data/home/yale/work/quay-worktrees/gap-meta-goal-record-timeout-coverage`）

### 改了什么（两处判据 + 一个补齐的修复集，⛔ 无新机制）

1. **`goals/AC-987-….md` 的 criterion：加入生产者已有的消费者排除**。逐字只加一个子句
   `||crit.indexOf('contradictedAchieved')>=0`（跳过条件），其余字节不动（`goal write AC-987 --criterion … --expect …` 落盘，提交 `3395795e6`）。语义 = `selectContradictedAchievedCandidates` 的同一条：**读取本读数产出的字段的判据，是它的下游，不能当它的输入**。
2. **`goals/AC-987-….md` 的 `timeoutMs: 90000`**（`goal write AC-987 --timeout-ms 90000`，提交 `a4dfce258`）：record 期限是 `resolveAcceptanceTimeout` 的最高档，值由**修复后实测**派生（见下表），⛔ 不是把 60000 抄大。
3. **`goals/AC-985-….md` 的 criterion：作用域从「字面 `node --test`」改为「结构上 spawn 了子进程」**
   （`/(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork)\(/`，与 `node --test` 取并集；提交 `57c9520cf`）。**why**：字面 token 只覆盖「把某一条命令拼在正文里」的记录，而本集合里最贵的 AC-987 走的是 `goal show` + `bash -c`，两个 token 都不含 ⇒ 连续 9 轮在门外死掉而门读 pass。这就是「按位置判定，不按关键词」在判据撰写上的形态。
4. **补齐 widened 门的修复集**（否则 AC-985 自己会红——绝不能靠留洞换绿）：作用域从 13 条变 20 条，新增的 7 条逐条按 `max(90000, ceil_15s(4×实测))` 声明 record 期限（提交 `ee19f0d5c`..`24da91798`）。

### 测量块（每行 = 该条 criterion 在仓库根实跑的墙钟；`--timeout 600000` 只抬测量这一跑的上限，避免测到「默认期限」而不是成本）

```
# AC id measuredMs declaredMs
AC-973 438 90000
AC-974 458 90000
AC-975 450 90000
AC-977 459 90000
AC-982 2961 90000
AC-983 429 90000
AC-987 16345 90000
```

`AC-987` 采三次：14872 / 16345 / 14973 ms（post-fix；4×16345 = 65380 < 90000，故取 90s floor）。宿主：128 核，测量时 loadavg 34.35 / 47.22 / 53.18——读数取自带负载的宿主机。

### AC 实跑（判据从 goal store 取出后逐字运行，⛔ 不重打）

- **AC（本任务判据）** ⇒ exit 0，stdout `{"timeoutMs":90000,"stillNests":true}`。
  两条臂都成立：record 声明了 90000 > 60000，且修复后同一条 criterion 14.4s 内给出判决。
- **AC-987 criterion（verbatim）** ⇒ exit 0，`{"achievedJudged":2,"notMet":["AC-968","AC-974","AC-975"],"contradictedAchieved":["AC-973"]}`，14409ms。
- **AC-985 criterion（verbatim）** ⇒ exit 0，`{"checked":20,"missing":0}`（13 → 20 条，20 条全部声明期限）。

### 负控制（判据能取假；每条都在临时副本里跑同一段 criterion）

- **AC-987 修复前形态**（fixture store 里把排除子句去掉）⇒ 自选成立（`self-selects: true`），`bash -c` 30s 上限下 **SIGTERM 被杀、未终止** ⇒ 这就是 9 轮 `not-evaluated(timeout)` 的机制。
- **AC-987 载体把 `contradictedAchieved` 清空** ⇒ exit 1：`goal-level conclusion is not reconciled with the achieved ACs it refutes: AC-973 is recorded achieved but its own guardrail criterion FAILS …`。
- **AC-987 载体把字段置 null（未测量）** ⇒ exit 3：`carrier not evaluated — goalOutcome.contradictedAchieved is not an array …`（硬规则 3b：未评估不得与合格同形）。
- **AC-985 去掉 AC-987 的 `timeoutMs:` 行** ⇒ exit 1，stderr 只点名 `AC-987`。
- **AC-985 去掉 AC-973 的 `timeoutMs:` 行** ⇒ exit 1，stderr 只点名 `AC-973`。

### 回归（判据文本被两处测试钉住，实跑）

- `node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs` ⇒ 8/8 pass（其中 (e) 直接跑 shipped AC-987 criterion 的正/负/未测三臂）。
- `node --test packages/quay/test/goal-criterion-timeout-resolution.test.mjs` ⇒ 9/9 pass。
- 无关基线红（⛔ 非本任务引入，主检出 `a3e91fbe4` 上同样红 2 条）：`plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs` ①②，实测 `cause:null`（期望 `spawn-timeout`）。

### 现场（需要人/manager 知道，⛔ 不是本任务能修的）

实现轮 `ps` 实测：**主检出上仍有一条 AC-987 的递归链在跑**（PID 系 `2259184 → 2358850 → 2436145 → 2623845 → 2776903 → 2912746 → 3076793 → 3223748`，最外层已 59 分钟，父进程是 systemd `--user` 起的 goal-driver 一侧）。本任务落地后**下一轮**才会读到新判据；在那之前该链不会自己结束。⛔ 我没有杀不属于本 worker 的进程——留给 manager 按 driver 生命周期授权处置。

## ADR-007 暗轴记录
- 该轴仍暗,理由：本任务只改 goal store 里三条判据的谓词/期限字段（`goals/AC-987`、`goals/AC-985` 及 7 条记录的 `timeoutMs` 声明），未新增/移动模块、未改 import 边；`packages/` 与 `plugin/` 的依赖结构、模块边界、重复抽象 L_D/L_G 读数不变。验收是行为级 fixture A/B（见上节负控制），不是依赖结构读数。

## Touches
- `goals/AC-973-goal-918-的护栏必须在与主指标同一生产载体上被读出-首次落地率-worker-rounds-per-task-p.md`
- `goals/AC-974-goal-918-的退出条件-点估计至少-10-必须由两臂重算-相对提升-10-且与载体自带-claim-对账-而不只判.md`
- `goals/AC-975-goal-918-的主指标必须按复杂度匹配-a-b-改进须在-changed-lines-touches-test-ti.md`
- `goals/AC-977-主指标载体必须绑定生产者的源码身份-载体由旧版生产者写出时-不得靠-ac-971-的墙钟新鲜度读成-当前.md`
- `goals/AC-982-goal-918-的四个主指标判定必须在载体生产者不匹配时拒绝评判-ac-968-973-974-975-应返回-not.md`
- `goals/AC-983-主指标-a-b-两臂的-有效产能-必须被记录且可比-载体须声明-slot-hours-pool-width-cpu-ps.md`
- `goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md`
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `tasks/gap-meta-goal-record-timeout-coverage.md`
