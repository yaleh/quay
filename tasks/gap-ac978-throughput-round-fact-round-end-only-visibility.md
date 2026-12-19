---
id: gap-ac978-throughput-round-fact-round-end-only-visibility
title: AC-978 判据读的那条 Fact 只有轮末可见：同一次返回里的 goal-outcome-disposition
  已即时落盘，throughput-ab-refresh 却在内存里等一个可能永远不来的轮末 —— 生产 11:10:59Z 真的跑了，判据仍读 1676
  分钟前
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-978
---
## Proposal

**（一）本轮取假读数（2026-12-19T11:32:27Z，主检出 `/data/home/yale/work/quay`）**

AC-978 判据逐字执行 ⇒ **exit 1**：

```
refresh routine last produced a round 1676min ago, beyond 2x its declared 120min interval
```

**（二）直接量：生产【发生了】，缺的是判据读的那条 Fact**

同一时刻的载体读数（`.quay/quality-round.jsonl`，102818 行 = 102801 条轮记录 + **17** 条 `kind:"immediate-fact"`）：

- 最后一条**轮记录**：`{"round":65,…,"ts":"2026-12-18T09:07:39.691Z"}` —— 此后载体上没有新的轮记录。
- 最后一条**即时记录**：`{"kind":"immediate-fact","round":1,"run_id":"qg-prod-anchor","pid":337351,"ts":"2026-12-19T11:11:44.536Z","routine":"throughput-ab-refresh","facts":[{"name":"goal-outcome-disposition",…}]}`，其 value 里 `carrierWindowEnd="2026-12-19T11:10:59.474Z"`、`carrierPath=/data/home/yale/work/quay/.quay/throughput-ab.json`、`verdict="not-achieved"`。

⇒ 生产者**在 11:10:59Z 真的重测并覆盖了载体**，例程**在 11:11:44Z 真的返回了**；判据却仍读「1676 分钟前」，因为它读的那条 Fact 只随**轮记录**落盘，而这一轮至今没有结束（`quay driver status --kind quality` 此刻 `running=1`、heartbeat 的 `stale_ms` 与 11:11:44 对齐，round 记录仍缺）。

**（三）机制：同一个返回值的两半，可见性不对称**

`plugin/scripts/throughput-ab-refresh-routine.ts:1797` 一次性交出两条 Fact：

```js
return [roundFact, buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root))];
```

而 `plugin/scripts/quality-gate-driver.ts` 只把**点名**的 Fact 即时落盘：

- `:3936` `export const IMMEDIATE_CARRIER_FACTS: readonly string[] = [GOAL_OUTCOME_DISPOSITION_FACT];`
- `:4382` 每条例程一返回就 `flushImmediateFactRecords(…, names: immediateCarrierFacts)`；
- `:4390` `const rec = computeRoundRecord({…})`、`:4398` 追加 —— **轮记录在整轮所有例程跑完之后**才写。

⇒ `goal-outcome-disposition` 即时可见；`throughput-ab-refresh`（AC-978 判据读的那条）**轮末才可见**。二者来自同一次返回、同一个 `ts`：一半已经落盘，另一半留在内存里等一个可能永远不来的轮末（12-18T09:07 的 round 65 就是 `stopped_mid_round`，那一整轮的 Fact 全部没有落盘）。该机制自己的块注释（`:3917-3930`）正是为这种情形写的——「若本轮被中止，新窗口的处置记录**永远**缺失」——**只给一条 Fact 装上了，漏了判据真正读的那条**（硬规则 5b：修的人只盯着被报出来的那一个）。

**（四）修法（只改可见性，⛔ 不改判据、不放宽容差、不新建第二条产出路径）**

把判据读的那条 Fact 的名字加进即时落盘集合 `IMMEDIATE_CARRIER_FACTS`，使它在**例程返回的那一刻**落一行 `kind:"immediate-fact"`，与 `goal-outcome-disposition` 同时可见。名字用该例程自己导出的 `ROUTINE_NAME`（`throughput-ab-refresh-routine.ts:235`）绑定，⛔ 不写第二份字面量副本；`quality-gate-driver.ts:300-306` 的 import 块目前还没有 `ROUTINE_NAME`，需要一并加上。

**为什么这不是「放宽判据」**：容差仍是 `2×intervalMinutes`，对象仍是 `name`/`value.mode`/`action` 三组字面量，生产者仍是同一条例程；改的只是**同一次返回的另一半何时可见**。反方向也可证：取假臂（`immediateCarrierFacts` 不含该名字 = 修前生产集合）下，同一在飞窗口里判据仍 exit 1，只有轮末才 exit 0 —— 修前修后唯一的差别就是这个窗口。

**（五）与既有任务的关系**

<!-- dedup-ref --> `gap-meta-kindrespawn`（todo，不认领 AC-978）修的是**另一条机制**：kind 环在同一模块链接错误上无限 respawn、整环停摆 26h（本轮实测：`2026-12-18T09:19Z → 2026-12-19T11:00Z` 之间 `.quay/anchor.log` 有 **6801** 行 `does not provide an export named 'beginTaskStatusRefSnapshot'`，每个 kind 的 respawn 计数到 **#1462**，期间 `quality-round.jsonl` 零轮记录）。那条是「机制不产出」，本条是「机制产出了而判据看不到」，**kept separate**：验收命令与失败臂互不相干。`gap-goal-outcome-disposition-lags-carrier-promotion`（done）建了这个即时落盘机制、只装了 `goal-outcome-disposition` 一条 —— 本条是它的兄弟实例，不是重做。`gap-ac978-throughput-round-witness-falsifiability`（done）只补了判据的可证假夹具，且正文明写「本任务不为它翻红」，未碰生产路径；`gap-anchor-transient-scope-has-no-restart-policy`（done）修的是「进程死了没人拉起」，而本轮故障的进程**一直活着**，故两者都没挡住这次的回归。

**（六）粒度**

`task-granularity-advice.ts --touches plugin/scripts/quality-gate-driver.ts --touches plugin/test/ac978-throughput-round-immediate-visibility.test.mjs --touches tasks/gap-ac978-throughput-round-fact-round-end-only-visibility.md --json`（本轮实跑）⇒ `peers: [gap-meta-deciderefreshdefer(ready)]`，共享文件仅 `plugin/scripts/quality-gate-driver.ts`；它的机制是 AC-184 自刷新的在飞轮推迟（`decideRefreshDefer` / `runRoutineWithWatchdog`），与本条的 `flushImmediateFactRecords` 调用点不同、验收互不相干 ⇒ **separate**（scheduler 按 Touches 串行，不损失并行度）。

## AC

- [x] AC1 正臂（在飞窗口内可见）：`node --test --test-reporter=tap plugin/test/ac978-throughput-round-immediate-visibility.test.mjs > /tmp/ac978-immediate.log 2>&1; echo exit=$?; grep -E '^# (pass|fail) ' /tmp/ac978-immediate.log` ⇒ `exit=0` ∧ `# fail 0`；该文件的这一臂跑一轮**真的** quality-gate-driver（临时 root，例程表里一条返回 `name:"throughput-ab-refresh"` ∧ `value.mode:"throughput-ab-refresh-round"` 的 Fact），在**轮记录尚未追加**时读 `<root>/.quay/quality-round.jsonl`，断言已存在 `kind:"immediate-fact"` ∧ `routine:"throughput-ab-refresh"` ∧ `facts[].name==="throughput-ab-refresh"` 的行；同一臂把 AC-978 判据原文指向该载体 ⇒ exit 0。把该行与判据输出贴进正文。
- [x] AC2 取假臂（修前集合 ⇒ 同窗口不可见、轮末才可见）：`node --test --test-reporter=tap --test-name-pattern='取假臂' plugin/test/ac978-throughput-round-immediate-visibility.test.mjs; echo exit=$?` ⇒ `exit=0`；这一臂用**同一夹具**但 `immediateCarrierFacts` 不含该名字（= 修前生产集合 `[goal-outcome-disposition]`），断言在飞窗口内 `kind:"immediate-fact"` 行**不存在** ∧ AC-978 判据对该载体 **exit 1**，而轮记录追加后同一条 Fact 存在 ⇒ 证明修的是可见性、⛔ 不是产出。两个 exit code 与「在飞不存在 / 轮末存在」两组读数贴进正文。
- [x] AC3 绑定与「判据未被改」不变量：`node -e "const s=require('fs').readFileSync('plugin/scripts/quality-gate-driver.ts','utf8');const i=s.indexOf('IMMEDIATE_CARRIER_FACTS: readonly string[]');const seg=i<0?'':s.slice(i,i+160);console.log(seg);process.exit(i>=0&&seg.includes('ROUTINE_NAME')?0:1)"` ⇒ exit 0（生产默认集合由例程导出的 `ROUTINE_NAME` 绑定，⛔ 第二份字面量副本）；且 `git diff --name-only develop...HEAD | grep -c '^goals/'` ⇒ **0**、`grep -c 'iv\*2' goals/AC-978-*.md` ⇒ **1**（判据文本与容差逐字节未变）。两条读数贴进正文。
- [ ] AC4 生产面：变更进入主检出并由 quality driver 加载后，`.quay/quality-round.jsonl` 上出现第一条 `kind:"immediate-fact"` ∧ `routine:"throughput-ab-refresh"` 的行，且 AC-978 判据逐字执行 ⇒ exit 0 并打印 `{ts,action,ageMinutes,intervalMinutes}` 且 `ageMinutes ≤ 2×intervalMinutes`；把该行与判据整行 JSON 贴进正文（该行只能由生产 driver、且只能在其自刷新加载新代码之后产出，执行者不得重启生产 driver）（待外部）
- [x] AC5 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac978-throughput-round-fact-round-end-only-visibility --allow-thin` ⇒ exit 0。

## DoD

- [x] 两向读数都在正文，夹具不冒称生产：AC1 的在飞窗口正臂（载体上已有该行 + 判据 exit 0）与 AC2 的负臂（同窗口无该行 + 判据 exit 1、轮末 exit 0）逐条贴出；⛔「测试存在」或「测试绿」不算落地。
- [x] 判据本身没被改动：`git diff --name-only develop...HEAD` 不含 `goals/`，且没有放宽 `intervalMinutes`、`iv*2` 容差或 `action` 枚举（AC3 的两条读数即此项的证据）。
- [x] 被见证的机制未被顺带改坏：`git diff --name-only develop...HEAD` 只列本任务 Touches 里的文件；`node --test plugin/test/goal-outcome-disposition-consumer.test.mjs plugin/test/quality-gate-driver-force-due.test.mjs` ⇒ 全绿（AC-988 既有的即时落盘臂与「即时行不是轮记录」的过滤臂不被新名字挤坏），把 `# pass/# fail` 两行贴进正文。
- [x] 新测试文件带 `// @test-group engine`（suite glob `plugin/test/*.test.mjs` 已覆盖），scoped 门结果以 AC5 收尾。

## Evidence

**（一）AC1 正臂（在飞窗口内可见）** — `node --test --test-reporter=tap plugin/test/ac978-throughput-round-immediate-visibility.test.mjs`

```
exit=0
# pass 2
# fail 0
# AC1 immediate row: {"kind":"immediate-fact","round":1,"run_id":"ac978-in-flight-window","pid":1297873,"ts":"2026-12-19T11:41:24.496Z","routine":"throughput-ab-refresh","facts":[{"name":"throughput-ab-refresh","value":{"mode":"throughput-ab-refresh-round","action":"refreshed","intervalMinutes":120,"producerIdentity":"fixture-producer","carrierWindowEnd":"2026-12-19T11:40:24.496Z"},"state":"verified"}]}
# AC1 criterion: {"ts":"2026-12-19T11:41:24.496Z","action":"refreshed","producerIdentity":"fixture-producer","ageMinutes":0,"intervalMinutes":120}
```

该臂的结构事实：探针跑在宿主轮内时，载体上**只有预置的那条旧轮记录**（`rounds.length === 1` ∧ `rounds[0].ts === seeded.ts`），而 `kind:"immediate-fact"` 行**已经在**（`routine:"throughput-ab-refresh"` ∧ `facts[].name==="throughput-ab-refresh"` ∧ `value.mode==="throughput-ab-refresh-round"`）⇒ AC-978 判据**原文**此刻 exit 0、打印 `ageMinutes=0 ≤ 2×120`。

**（二）AC2 取假臂（修前集合 `[goal-outcome-disposition]`）** — `node --test --test-reporter=tap --test-name-pattern='取假臂' plugin/test/ac978-throughput-round-immediate-visibility.test.mjs`

```
exit=0
# pass 1
# fail 0
# AC2 in-flight immediate records: 0, criterion exit: 1
# AC2 in-flight rejection: refresh routine last produced a round 1800min ago, beyond 2x its declared 120min interval
# AC2 round-end criterion: exit 0 {"ts":"2026-12-19T11:41:28.516Z","action":"refreshed","producerIdentity":"fixture-producer","ageMinutes":0,"intervalMinutes":120}
```

同一夹具、同一窗口：`kind:"immediate-fact"` 行**不存在** ∧ 判据 exit 1；轮记录追加后同一条 Fact 存在（`freshRound.facts` 含它）⇒ 轮末 exit 0。**修的是可见性，⛔ 不是产出。**

⚠️ 夹具的第一版把载体做成空文件 ⇒ 判据在飞窗口内以 **ENOENT 崩溃** exit 1，而不是**判假**；崩溃与拒判不同态（硬规则 3b），故夹具改为预置一条 1800 分钟前的旧轮记录，取假臂因此在飞窗口内复现的正是生产那条读数原文（`beyond 2x its declared 120min interval`）。

**（三）AC3 绑定与「判据未被改」**

```
$ node -e "…indexOf('IMMEDIATE_CARRIER_FACTS: readonly string[]')…"
IMMEDIATE_CARRIER_FACTS: readonly string[] = [GOAL_OUTCOME_DISPOSITION_FACT, THROUGHPUT_AB_REFRESH_ROUTINE_NAME];
AC3a exit=0
$ git diff --name-only develop...HEAD | grep -c '^goals/'
0
$ grep -c 'iv\*2' goals/AC-978-*.md
1
```

`THROUGHPUT_AB_REFRESH_ROUTINE_NAME` 是 import 块里 `ROUTINE_NAME as …` 的别名（同一个 `throughput-ab-refresh-routine.ts:235` 导出），⛔ 没有第二份 `"throughput-ab-refresh"` 字面量副本。判据文本与 `iv*2` 容差逐字节未动，`action` 枚举未动。

**（四）被见证的机制未被改坏** — `node --test plugin/test/goal-outcome-disposition-consumer.test.mjs plugin/test/quality-gate-driver-force-due.test.mjs`

```
# pass 13
# fail 0
```

⚠️ 这里有一处**必需的连带修改**（已写进 Touches）：AC-988 的在飞臂原来断言 `rec.facts.length === 1`（「只落点名的那条 Fact」）。刷新例程本身就是一次返回**两条** Fact 的那一方；新名字点名之后，那条记录必然带 2 条，于是计数把「多了一条**点名**的 Fact」误读成「整轮 Facts 被提前落了一遍」。改法保留原不变量（只落点名的）：断言**名字序列** `[throughput-ab-refresh, goal-outcome-disposition]`（顺序即例程返回序），未点名的一条仍会让它变红；`rec.facts[0]` 相应改为按名字取。这是同一不变量的更强陈述，⛔ 不是放宽。

**（五）AC5 本任务 scoped 门**

```
$ bash scripts/test.sh --for-task gap-ac978-throughput-round-fact-round-end-only-visibility --allow-thin
exit=0
```

（首跑为 `PREBUILT_DIST_MISSING`；按提示在 worktree 内 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 产出 dist 后重跑。）

**（六）AC4（待外部）**：生产面那一行只能由主检出的 quality driver **自刷新加载本改动之后**产出；执行者未重启生产 driver，故该条保持未勾。

## Touches

- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/ac978-throughput-round-immediate-visibility.test.mjs`
- `plugin/test/goal-outcome-disposition-consumer.test.mjs`
- `tasks/gap-ac978-throughput-round-fact-round-end-only-visibility.md`

## Dark Axis

该轴仍暗,理由:本条只在既有的即时落盘名字集合里加一个名字（并用既有导入的 `ROUTINE_NAME` 绑定），不新增模块、包或导入边 ⇒ L_D/L_G 无增量读数；本轮未运行 archguard，故不给出数值。
