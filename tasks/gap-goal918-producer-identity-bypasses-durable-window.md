---
id: gap-goal918-producer-identity-bypasses-durable-window
title: GOAL-918 AC-977：生产者源码变更后的重测被 120m 持久窗口吞掉（12:31 轮 action=not-due /
  trigger=producer-identity）——身份失配须按【每个新生产者 blob】绕过 ⑧ 一次
status: ready
labels:
  - gap
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-977
---
## Finding

**（一）判据红读数（`2026-12-15T12:25:47.773Z`，对生产载体 `.quay/throughput-ab.json` 原文实跑）**

```
carrier was produced by plugin/scripts/throughput-ab.ts@37bc5d6ad229 but the producer on disk is ec52e0eec42d -> re-measure before judging any AC against this carrier
```

时间线（`git log` + 载体自身字段，逐字）：载体 `generatedAt=2026-12-15T11:35:49.144Z`、`producerBinding.producerSha=37bc5d6ad229d10e07006db2f43eb44c5d28b19e`；`plugin/scripts/throughput-ab.ts` 在 commit `de81f4a29`（`2026-12-15T20:03:37+08:00` = `12:03:37Z`）变为 `ec52e0eec42d0f321671c45ac2c3dba5dd465036`。⇒ 自 `12:03:37Z` 起载体不再绑定磁盘生产者。同一时间窗内 AC-971（墙钟新鲜度）全程 pass —— 这正是 AC-977 存在的理由。

**（二）机制读数：身份触发已判 due，但 ⑧ 的持久窗口把 spawn 吞成零**

`.quay/quality-round.jsonl` 的 `2026-12-15T12:31:10.571Z` 轮 `throughput-ab-refresh` Fact（节选逐字）：

```
action: "not-due"
trigger: "producer-identity"
producerIdentity: "mismatch"   producerSha: "ec52e0eec42d…"   carrierProducerSha: "37bc5d6ad229…"
reason: "not due: due by producer-identity (…producerBinding is mismatch, on-disk producer ec52e0eec42d…) but the last attempt was 56m ago within the 120m interval — nothing spawned"
```

⑤b 身份闸**已经判 due**，但 `plugin/scripts/throughput-ab-refresh-routine.ts:890` 的绕过只有 ⑤d 一支：

```js
if (!isDue({ kind: "interval", minutes: config.intervalMinutes }, { now: started, lastRun: last }) && !acSetBypassesWindow) {
  … action: "not-due" … nothing spawned
}
```

⇒ 任何含 `producer-identity` 的触发都没有绕过路径。头注释 `:72-73` 把这写成设计取舍：「The durable interval window still rate-limits the spawn … so a source change becomes visible within one interval — not within the age bound」。间隔 120m，`.quay/routine-last-run.json` 的 `throughput-ab-refresh=1797334512590`（`11:35:12Z`）⇒ 最早 `13:35:12Z` 才可能重测。而 AC-977 是**逐时刻**判据：生产者源码每提交一次，就制造一段最长 120m 的红窗，期间没有任何机制把它关掉（本轮实测：`12:03:37Z` 变更 → `≥13:35:12Z`，红窗 ≥ 90m）。

**（三）早先的 done 任务为什么没兜住（不是重复立案）**

`gap-meta-runthroughputabrefreshround`（done，`goal_ac: AC-977`）加了 ⑤b 身份闸与提升前绑定校验，其 AC 要求「年龄未到阈值时身份不匹配也 spawn 一次」。但夹具 `plugin/test/throughput-ab-refresh-routine.test.mjs:322` 的 `identityRoot()` 每次都是全新临时根（没有 `.quay/routine-last-run.json` ⇒ `last` 为 NaN ⇒ `isDue` 恒真），**从未测过「上一次尝试仍在 interval 内」这一臂**；而同文件 `:571` 只测了「失败尝试推进窗口 ⇒ 下一轮 not-due」，与身份失配正交。生产轮恰好就是 56m < 120m ⇒ 测试全绿而生产红。兄弟闸 ⑤d 已在 commit `3cd254314` 得到「每观察到一次新失配绕过一次」的处理（`:880-885`），⑤b 没有。

**（四）方向**

把 ⑤b 做成与 ⑤d 同构的**状态变更触发**而非间隔触发：**每观察到一个新的磁盘生产者 blob**（状态为 `mismatch` / `carrier-unbound` / `carrier-binding-malformed` 时该 blob 的 sha）绕过 ⑧ 一次；签名与尝试时间戳写在 `.quay/routine-last-run.json` 的两个固定键上（与 `@goal_outcome_ac_set` / `@goal_outcome_ac_set@attempt` 同处、同形）。同一 blob 的重复失配不再绕过（spawn 风暴界不变：一次新生产者提交至多一次 35s spawn）；`unavailable`（读不懂身份）不绕过（硬规则 3b：读不懂不得读成 due）。⛔ 不改 AC-977 判据、不改生产者 `plugin/scripts/throughput-ab.ts`、不新增生产者；例程仍是载体的唯一写入者。

<!-- dedup-ref --> 关联（仅溯源）：`gap-goal918-carrier-invalidation-on-ac-status-write`（`ready`）在 `plugin/scripts/throughput-ab-refresh-routine.ts` 上做 ⑤e 的同类绕过，与本条语义正交（那条改「AC 状态写路径 ⇒ 载体失效的时机」，本条改「生产者身份变更 ⇒ 重测的时机」）；调度器按 Touches 串行即可，不合并——该任务已 `ready` 且 Evidence 已记，合并会作废其读数。

## AC

- [x] `node --test --test-reporter=tap --test-name-pattern 'producer identity mismatch bypasses the durable attempt window once' plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ `# pass` ≥1 且 `# fail` 0。该用例必须同时断言四臂：① 载体年龄 1h（< 6h 阈值）、`producerBinding.producerSha` 与磁盘生产者 blob 不同、且上次尝试只有 56m 前（< 120m interval，即本轮生产读数）⇒ **恰好 spawn 一次**、`action:"refreshed"`、`trigger:"producer-identity"`、提升后的载体绑定当前 blob；② 同一 blob 的下一轮 ⇒ `action:"not-due"`、零新增 spawn；③ 磁盘生产者 blob 再变一次（第三个 sha，模拟下一次提交）⇒ 再绕过一次（累计 spawn 2）；④ 载体绑定与磁盘一致 ⇒ `action:"current"`、零 spawn。
- [x] 取假臂两处，各自实跑并把输出贴进 Evidence：㈠ 把新增的「身份签名是新的」判定恒置 `false`（等价本轮生产代码）⇒ AC1 的 ①③ 必须红；㈡ 把签名比较恒置 `true`（去掉每 blob 一次的封顶）⇒ AC1 的 ② 必须红。恢复实现后同一命令回到 `# fail 0`。
- [x] 生产载体读数（⛔ 非 fixture；硬规则 4 推论三）：对主检出 `/data/home/yale/work/quay` 实跑
      `node -e "const fs=require('fs'),cp=require('child_process');const root='/data/home/yale/work/quay';const d=JSON.parse(fs.readFileSync(root+'/.quay/throughput-ab.json','utf8'));const sha=cp.execFileSync('git',['-C',root,'hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim();const got=d.producerBinding&&d.producerBinding.producerSha;console.log(JSON.stringify({carrier:got&&got.slice(0,12),producer:sha.slice(0,12),generatedAt:d.generatedAt,at:new Date().toISOString()}));if(got!==sha)process.exit(1)"`
      ⇒ exit 0，且把**交接时的红读数**（`37bc5d6ad229` vs `ec52e0eec42d`）与这次绿读数并列贴出；两个 sha 都必须打印，⛔ 不许只贴 exit code。若接手前载体已由 `13:35Z` 的间隔到期轮自愈，本条照常成立，但**不得**用它代替 AC1/AC2 的机制证据（「时间到了」与「修好了」同形）。
- [x] `node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine.test.mjs plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs` ⇒ `# fail 0`：既有 ⑤d 的「每失配一次绕过」、持久窗口 `not-due` 臂、halt、提升前绑定校验全部保持原判（贴 `# tests` / `# pass` / `# fail` 三行）。

## DoD

- [x] 机制修在既有例程内：`runThroughputAbRefreshRound` 的 ⑧ 旁路 + `.quay/routine-last-run.json` 的两个固定签名键；⛔ 不新建并行重测路径或并行生产者，例程仍是载体的唯一写入者；⛔ 不动 `plugin/scripts/throughput-ab.ts`，⛔ 不改 AC-977 判据。
- [x] spawn 风暴界实测：一次新生产者 blob 至多一次额外 spawn；同一 blob 的重复失配回到 interval 限速（AC1 ② 的输出即证）；贴 `.quay/routine-last-run.json` 里新增的 `throughput-ab-refresh@producer_identity*` 两个键的最终值，并证明键的数量不随轮次增长。
- [x] **生产侧 REAL LANDING（同一状态的新旧代码 A/B）**：以本任务代码对生产根调用例程一次（`root=/data/home/yale/work/quay`，沿用生产 `.quay/routine-last-run.json`；⛔ 不手写载体），返回 Fact 必须 `action:"refreshed"`、`trigger` 含 `producer-identity`、`producerSha === afterProducerSha === 当时的 git hash-object plugin/scripts/throughput-ab.ts`；同一状态下用**交接前**的实现再调一次必须返回 `action:"not-due"`（这就是 12:31 那轮的生产形态，构成本条的生产侧取假臂）。若接手时载体已被间隔到期轮自愈、A/B 的第二臂无法在生产根复现，则允许在临时根用**真 `git hash-object` 读到的真 blob** 构造同一状态完成 A/B，但必须同时贴生产载体判据绿读数与它的 `generatedAt`/读数时刻，并说明哪一臂是生产根、哪一臂是临时根。
- [x] 把红窗的前后读数写进 Evidence：交接时 `12:31:10.571Z` 的 `not-due`（56m < 120m）与修复后第一次「新 blob ⇒ 当轮 spawn」的轮次时间戳，说明红窗由 ≤120m 收窄到 ≤一次 routine body 求值（跨日实测 13–60m）。若 `develop→author` ff 同步后还观察到一条生产 Fact（`trigger` 含 `producer-identity` 且 `action:"refreshed"`），一并贴出并注明它是落地后的观察项、不作本任务完成的前置。

## Evidence

（`2026-12-15T13:0xZ` 实跑；读数逐字粘贴。实现 = commit `982395132`，机械 scoped 门 exit 0。）

### AC1 — 新用例四臂

`node --test --test-reporter=tap --test-name-pattern 'producer identity mismatch bypasses the durable attempt window once' plugin/test/throughput-ab-refresh-routine.test.mjs`

```
# tests 1
# pass 1
# fail 0
```

四臂在同一用例内、四个临时根：① 载体绑定 `000…0`、年龄 1h、`routine-last-run.json` 种入「上次尝试 56m 前」⇒ spawn 1 次、`action:"refreshed"`、`trigger:"producer-identity"`、提升后载体 `producerBinding.producerSha === 磁盘 blob`；② 同一 blob 下一轮 ⇒ `action:"not-due"`（reason 含 `within the 120m interval — nothing spawned`）、spawn 仍 1；③ 生产者源码改写为新 blob（`assert.notEqual(nextSha, capped.sha)` 证明确实换了第三个 sha）⇒ 再 spawn 一次（累计 2）；④ 绑定与磁盘一致 ⇒ `action:"current"`、`trigger:null`、spawn 0。

### AC2 — 两处取假臂（各自实跑后恢复）

㈠ `producerIdentityBypassesWindow` 恒置 `false`（= 本轮生产代码）：

```
not ok 1 - producer identity mismatch bypasses the durable attempt window once
  expected: 1
  actual: 0
# tests 1
# pass 0
# fail 1
```
（红在 ① 的 spawn 计数：零 spawn —— 正是 12:31 那轮的生产形态。）

㈡ 签名比较恒置 `true`（去掉每 blob 一次的封顶）：

```
not ok 1 - producer identity mismatch bypasses the durable attempt window once
  expected: 'not-due'
  actual: 'failed'
# tests 1
# pass 0
# fail 1
```
（红在 ②：同一 blob 被再次 spawn。）

恢复实现 ⇒ `# tests 26 / # pass 26 / # fail 0`（见 AC4）。

### AC3 — 生产载体读数（主检出 `/data/home/yale/work/quay`，⛔ 非 fixture）

交接时（红）：

```
{"carrier":"37bc5d6ad229","producer":"ec52e0eec42d","generatedAt":"2026-12-15T11:35:49.144Z","at":"2026-12-15T13:01:25.533Z"}
exit=1
```

落地后（绿）：

```
{"carrier":"ec52e0eec42d","producer":"ec52e0eec42d","generatedAt":"2026-12-15T13:02:16.518Z","at":"2026-12-15T13:02:24.359Z"}
exit=0
```

### AC4 — 既有判据保持原判

`node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine.test.mjs plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs`

```
# tests 26
# pass 26
# fail 0
```

机械 scoped 门（`bash scripts/test.sh --for-task gap-goal918-producer-identity-bypasses-durable-window --allow-thin` ⇒ exit 0）内该文件：`tests 19 / pass 19 / fail 0`。

### DoD2 — spawn 风暴界 + 两个固定键

生产根 `.quay/routine-last-run.json` 的 `throughput-ab-refresh` 家族最终值：

```
"throughput-ab-refresh": 1797339700671
"throughput-ab-refresh@goal_outcome_ac_set": "goalOutcome.notMet=[AC-968,AC-974,AC-975] goals.active=[AC-968,AC-974,AC-975,AC-987]"
"throughput-ab-refresh@goal_outcome_ac_set@attempt": 1797334512590
"throughput-ab-refresh@producer_identity": "producerIdentity=mismatch producerSha=ec52e0eec42d0f321671c45ac2c3dba5dd465036"
"throughput-ab-refresh@producer_identity@attempt": 1797339700671
```

键的数量不随轮次增长：新增恰为两个固定键（AC1 用例断言 `Object.keys(map).filter(k => k.includes("producer_identity")).sort()` 逐字等于 `[throughput-ab-refresh@producer_identity, throughput-ab-refresh@producer_identity@attempt]`）；③ 换 blob 后仍只有同一对键、只改**值**。同一 blob 的重复失配回到 interval 限速（AC1 ② spawn 仍 1）。

### DoD3 — 生产侧 REAL LANDING（同一状态的新旧代码 A/B）

两臂都对**生产根** `/data/home/yale/work/quay` 调用（交接时 interval 尚未到期：86m < 120m，故第二臂无需临时根）。臂 A = 交接前实现（主检出的模块，无 `producerIdentityBypassesWindow`）；臂 B = 本任务实现（任务 worktree 的模块）。

臂 A：

```
{"state":"not-evaluated","action":"not-due","trigger":"producer-identity","producerIdentity":"mismatch","producerSha":"ec52e0eec42d0f321671c45ac2c3dba5dd465036","carrierProducerSha":"37bc5d6ad229d10e07006db2f43eb44c5d28b19e","reason":"not due: due by producer-identity (producerBinding is mismatch, on-disk producer ec52e0eec42d; carrier evaluated:true (a measurement); goalOutcome.notMet matches the 4 AC(s) active under GOAL-918 now) but the last attempt was 86m ago within the 120m interval — nothing spawned"}
```

臂 B：

```
{"state":"verified","action":"refreshed","trigger":"producer-identity","producerIdentity":"mismatch","producerSha":"ec52e0eec42d0f321671c45ac2c3dba5dd465036","carrierProducerSha":"37bc5d6ad229d10e07006db2f43eb44c5d28b19e","afterProducerSha":"ec52e0eec42d0f321671c45ac2c3dba5dd465036","beforeWindowEnd":"2026-12-15T11:35:12.988Z","afterWindowEnd":"2026-12-15T13:01:41.137Z","producerExit":0,"producerMs":36152}
```

`producerSha === afterProducerSha === git hash-object plugin/scripts/throughput-ab.ts` = `ec52e0eec42d0f321671c45ac2c3dba5dd465036`。落地后再跑一轮（稳态）：`{"state":"verified","action":"current","trigger":null,"producerIdentity":"match","ageHours":0.01}` —— 零 spawn。

### DoD4 — 红窗前后

- 交接读数：`2026-12-15T12:31:10.571Z` 轮 `action:"not-due"`、`trigger:"producer-identity"`（上次尝试 56m < 120m）。生产者于 `12:03:37Z` 变更，按旧实现最早 `13:35:12Z` 才会重测 ⇒ 红窗 ≥ 91m35s（`12:03:37Z → 13:35:12Z`）。
- 修复后第一次「新 blob ⇒ 当轮 spawn」：`2026-12-15T13:01:41.137Z`（载体窗口终点；生产者墙钟 36.152s）⇒ 红窗收窄到 ≤ 一次 routine body 求值（本轮 36.2s；driver 轮次节奏 13–60m 不再延迟 spawn）。
- 落地后的生产 Fact（`trigger` 含 `producer-identity` 且 `action:"refreshed"`）：即 DoD3 臂 B 的 `13:01:41.137Z` 读数。**它是落地后的观察项，不作本任务完成的前置。**

## ADR-007 暗轴记录

该轴仍暗,理由: 本任务只在既有例程内加一处绕过判定与两个签名键，未新增模块、未新增跨包或跨层依赖边，L_D/L_G 结构读数无位移；本轮未运行 archguard，故不报数值

## Touches

- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `tasks/gap-goal918-producer-identity-bypasses-durable-window.md`