---
id: gap-coldstart-carrier-producer-identity-forces-remeasure
title: GOAL-920 AC-1023：coldstart 载体 producerSha 与盘上生产者不一致时被 1440m 持久窗口吞成
  not-due（生产载体实测 1060m/1440m、失配已 7h、窗口还要 6h20m）——身份失配须按每个新生产者 blob
  绕过窗口一次，并强制本轮调用例程
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1023
---
## Finding

**（一）判据红读数（`2026-12-20T12:18:02.135Z`，主检出对 AC-1023 实跑，逐字）**

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1023 --root /data/home/yale/work/quay
"reason": "acceptance failed (exit 1) — … UNMET: the carrier declares producerSha=000...0 while the producer on disk is fff...f, and the routine answered not-due (producerRuns=0) - the carrier stays unjudgeable until the declared interval elapses"
exit=1
```

**（二）同一形态在生产载体上（⛔ 非 fixture；硬规则 4 推论三）**

`.quay/report-goal-920-coldstart.json` 原文读数：

```
generatedAt                      2026-12-19T18:36:32.305Z
evaluated                        true
producerBinding.producerSha      1f568731140c253395124b425d6655bf78902845
producerBinding.intervalMinutes  1440
git hash-object plugin/scripts/coldstart-warmup-carrier.ts = cad1270831fee88c335a007f1145c89fa4ddf6a3
```

生产者源码在 commit `5db9ec131f55d4ba1ba954d93df2363377090574`（`2026-12-20T05:09:25Z`，"coldstart-carrier: project AC-1008's isolation + preview blocks"）换了 blob ⇒ **自 05:09Z 起载体不再绑定盘上生产者**。`.quay/routine-last-run.json` 的 `coldstart-carrier = 1797705392282`（`2026-12-19T18:36:32.282Z`）⇒ 持久窗口最早 `2026-12-20T18:36:32Z` 才开。

用**生产根的真实载体 + 真实 `readProducerSha` + 真实 last-run 副本**、`runProducer` 换计数桩（零 spawn、零模型调用）跑一轮，逐字：

```
{"state":"not-evaluated","action":"not-due","producerShaDeclared":"1f568731140c253395124b425d6655bf78902845","producerShaOnDisk":"cad1270831fee88c335a007f1145c89fa4ddf6a3","producerShaMatches":false,"minutesSinceLastRun":1060,"carrierAgeMinutes":1060,"producerRuns":0}
reason: not due: ran 1060m ago within the 1440m interval — nothing ran
```

⇒ 失配**已经被测出**（`producerShaMatches:false` + 两个 sha 都在 Fact 里），随后被 1440m 持久窗口整段丢弃：从 05:09Z 到 18:36Z 的 ~13.5 小时里，任何读该载体的判据只能读到旧生产者写下的读数，而例程每轮回答 `not-due`、零重测。AC-1023 的 `origin` 记录的正是同一条失配（`written by coldstart-warmup-carrier@1f568731140c but the producer on disk is cad1270831fe`）。

**（三）机制：失配是在两道闸之间被丢掉的，不止一道**

1. **轮内**：`plugin/scripts/coldstart-carrier-routine.ts:366-390` 的 ④b 算出 `producerShaMatches:false` 后**刻意落到** ⑤（`:392-402` 的 `isDue`）——⑤ 是纯 interval 闸，`last` 在窗口内 ⇒ 直接 `action:"not-due"` 早退，⑥（`:404-409`，唯一推进窗口并调用生产者的地方）一次都到不了。
2. **轮外**：quality driver 的例程循环 `plugin/scripts/quality-gate-driver.ts:4426` 只在 `scheduleIsDue(r.schedule, …)` 为真时调用例程 —— 对 1440m 的 coldstart 例程，生产者一改，**轮体根本不会被调用**，轮内那道闸连执行都执行不到。
   `RoutineSpec.forceDue`（`plugin/scripts/driver-runtime.ts:4352-4359`；消费点 `quality-gate-driver.ts:4401-4421`，为真 ⇒ 本轮无条件调用并排在轮头）就是为此存在的第二道 due 时钟。**目前只有 `throughput-ab-refresh-routine.ts:1760-1774` 实现了它**，coldstart 例程没有。

⇒ 只修轮内（让 ⑤ 在失配时放行）在生产上仍是死码，与 `gap-goal918-carrier-remeasure-invocation-interval-gate` 记录的 throughput 家族「8.5h 零次重测」是同一个结构缺陷。两半属于同一个机制「**生产者身份变化是一次状态变更，必须当轮重测**」，必须一起改。

**（四）速率上限必须留住（⛔ 不是「每轮一枚 55s 协议」）**

该例程一次运行 = ~55s + 2 次真模型调用（头注释 `:71-82` 的实测成本）。若失配**无条件**绕过 ⑤，一次持久的生产者失败就把轮变成每轮 55s 的义务循环 —— 正是头注释 `:53-57` 把持久窗口定义为**速率限制器**要防的。同族先例 `gap-goal918-producer-identity-bypasses-durable-window`（done，AC-977）的解法是**状态变更触发**而不是间隔触发：签名 = 本次观察到的身份读数（声明的生产者 sha + 盘上 sha），与「上一次**实际尝试过**的签名」相同 ⇒ 受窗口限速；不同（新的生产者 blob，或载体换了声明）⇒ 绕过一次。签名与尝试时刻写在 `routine-last-run.json` 的**两个固定键**上（⛔ 不是每个 blob 一个键）。

**（五）5b：同一原则的其它适用点（`grep -ln producerBinding plugin/scripts/*.ts` ⇒ 6 文件，其中 2 个是生产者本体）**

| 家族 | 身份读法 | 现状 |
|---|---|---|
| `throughput-ab-refresh-routine.ts` | `producerSha` vs 盘上 blob | 两半都已落地（`gap-goal918-producer-identity-bypasses-durable-window` + `gap-goal918-carrier-remeasure-invocation-interval-gate`，均 done）——本任务照抄其形状 |
| `coldstart-carrier-routine.ts` | `producerSha` vs 盘上 blob | **本任务**（轮内绕过与轮外 `forceDue` 都缺） |
| `report-refresh-routine.ts` | `current` 闸**完全不读** `producerBinding` | 由 `gap-ac1012-report-carrier-producer-binding`（ready，`goal_ac: AC-1012`）承接，不在本任务内 |
| `ready-pool-apply-overhead-ab-refresh-routine.ts` | 只按**名字** `producedBy` 绑定，无源码 sha | 同一「测出失配再被窗口吞掉」形状（`:624` 的 `not-due` reason 里明写 `the carrier is NOT current — trigger …`），但**生产者源码一改不会让它的绑定失效**（没有 sha 可比）⇒ 本 AC 的身份触发在那里不存在；⛔ 不并入本任务，⛔ 不顺手改它 |

<!-- dedup-ref --> 去重（机制面，非症状词）：`grep -rlE 'goal_ac:[[:space:]]*AC-1023' tasks/ goals/` ⇒ 0；`grep -rl 'AC-1023' tasks/` 只命中 5 个把 `1023` 当数字用的无关任务（`gap-ac912-…` 等）。`coldstart`×`forceDue` ⇒ 0 文件；`producerSha`×`not-due` ⇒ 只命中 throughput 家族的 `gap-goal918-producer-identity-bypasses-durable-window` 与机制不同的 `gap-ac979-carrier-measurement-witness`。**本机制无人认领。**

<!-- dedup-ref --> 粒度：`task-granularity-advice.ts --touches plugin/scripts/coldstart-carrier-routine.ts --touches plugin/test/coldstart-carrier-routine.test.mjs` ⇒ `peers: [gap-routine-semantic-dedup-scan-routine-cli-main-triplicate]`（ready，共享 `coldstart-carrier-routine.ts`），**保持独立**：那条是例程 CLI `main` 三处重复的去重扫描，机制正交；调度器按 Touches 串行，不会并行冲突。

## 修法（照此实现，⛔ 不新建并行机制）

1. **一个身份判读，三处使用**：把「载体声明的 `producerBinding.producerSha` vs 盘上生产者 sha」抽成 `coldstart-carrier-routine.ts` 里的**一个**导出函数，返回**枚举态**（`match` / `mismatch` / `carrier-unbound` / `unavailable`，⛔ 不是布尔）；④b 的 `current` 判定、⑤ 的绕过判定、`forceDue` 谓词三处都读它。⛔ 第二个 `git hash-object` 站点、⛔ 第二份比较。
2. **⑤ 的状态变更绕过**：判读为 forcing（`mismatch` / `carrier-unbound`；⛔ `unavailable` —— 读不懂身份不得读成 due，硬规则 3b）时，签名含「状态 + 声明 sha + 盘上 sha」；与 `coldstart-carrier@producer_identity@attempt` 记录的签名不同 ⇒ 绕过 ⑤ 一次。**复用** `plugin/scripts/throughput-ab-refresh-routine.ts:544-578` 已导出、按例程名参数化的三个通用件（`readProducerIdentityAttempt` / `recordProducerIdentityAttempt` / `producerIdentityBypassesWindow`），显式传 `"coldstart-carrier"`；⛔ 不复制那段 read-modify-write，⛔ 不另造键名约定。若判定该搬家，就把三个件抬进共享家并让**两处调用点**（throughput / coldstart）都 import 同一实现。
3. **只在真正尝试时落戳**：签名与时刻在 ⑥ 里、与 `writeLastRun` 同一处（`runProducer` 之前）写；`not-due` / `halted` / `disabled` 的轮**不得**改写上一次的戳（否则「没跑」与「跑过」同形）。
4. **`forceDue`**：`buildColdstartCarrierRoutine` 在例程启用时（⛔ 非 `enabled:false`、⛔ 非坏配置段——那两态靠 interval 轮记 `disabled` / `failed` 观测，不靠强制）挂上谓词：同一判读为 forcing ⇒ `{forced:true, reason, evaluated:true}`；载体或身份**读不到** ⇒ `{forced:false, evaluated:false, reason}`（判不了 ≠ 不强制）；其余 ⇒ `{forced:false, evaluated:true}`。谓词零 spawn、不写任何状态。
5. **Fact 可分辨**：`producerIdentity`（枚举态）常驻；窗口被绕过时记 `windowBypass:"producer-identity"`，使「间隔到点」与「状态变更」在轮记录里不同形（硬规则 3b）。
6. ⛔ 不改 `plugin/scripts/coldstart-warmup-carrier.ts`（生产者与其 `producerBinding` 写法不动）、⛔ 不改 AC-1023 判据、⛔ 不动 `report-refresh-routine.ts`（AC-1012 的任务在飞）、⛔ 不为取证手跑生产者 `--run`（那会把「机制自愈」换成「人手动刷」，并花掉 2 次真模型调用）。

落地后的观察（⛔ 不作为本任务的完成条件，硬规则 12）：代码进入 driver 所加载的检出后，下一条 `coldstart-carrier` 轮应真实 spawn 生产者一次并把载体 `producerBinding.producerSha` 刷成当时的盘上 blob；观察到就贴该轮 Fact 与载体新 `generatedAt`，未观察到不阻碍收尾。

## AC

- [ ] AC1｜判据转绿：任务 worktree 内 `cd <worktree> && node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1023 --root <worktree>` ⇒ exit 0，贴 gate 的 verdict 行与 exit code。⛔ 不接受「在别的检出绿」——判据里的 `import './plugin/scripts/coldstart-carrier-routine.ts'` 解析的是**进程 cwd**。
- [ ] AC2｜轮内四臂（新用例名必须能被 `--test-name-pattern` 选中）：`node --test --test-reporter=tap --test-name-pattern 'producer-identity mismatch bypasses the durable window once' plugin/test/coldstart-carrier-routine.test.mjs` ⇒ 贴命中的 `ok` 行与 `# fail 0`。同一用例必须断言：① 载体新鲜、声明节奏正确、声明 sha ≠ 盘上 sha、`routine-last-run.json` 里上次尝试只有 60s ⇒ **spawn 恰一次**、`action:"refreshed"`、`windowBypass:"producer-identity"`、`producerShaMatches:false` 且两个 sha 都在 Fact 里；② 同一 blob 的下一轮 ⇒ `action:"not-due"`、spawn 计数不变（速率上限仍由持久窗口持有）；③ 盘上 blob 再变一次（第三个 sha）⇒ 再绕过一次（累计 spawn 2）；④ 载体绑定与盘上一致 ⇒ `action:"current"`、零 spawn（正控制，证明闸不是「永远放行」）。
- [ ] AC3｜轮外强制调用（新用例名含 `forceDue`）：`node --test --test-reporter=tap --test-name-pattern 'forceDue' plugin/test/coldstart-carrier-routine.test.mjs` ⇒ `# fail 0`，并断言四态：失配 ⇒ `forced:true, evaluated:true`；一致 ⇒ `forced:false, evaluated:true`；身份读不到（`sha:null`）⇒ `forced:false, evaluated:false`（⛔ 与「判过、无需强制」同形）；`enabled:false` 与坏配置段 ⇒ 例程 spec 上**没有** `forceDue`。
- [ ] AC4｜两处取假臂，各自实跑后把输出贴进 Evidence：㈠ 绕过判定恒置 `false`（= 交接时的生产代码）⇒ AC2 ① 红（spawn 0 / action 不是 `refreshed`）；㈡ 「签名相同 ⇒ 限速」恒置 `false`（= 每轮都绕过）⇒ AC2 ② 红（第二轮又 spawn）。恢复实现后同一命令回到 `# fail 0`。
- [ ] AC5｜既有臂不退化：`node --test --test-reporter=tap plugin/test/coldstart-carrier-routine.test.mjs` ⇒ 贴 `# tests` / `# pass` / `# fail` 三行且 `# fail 0`；`node --test --test-reporter=tap plugin/test/quality-gate-driver-force-due.test.mjs` ⇒ `# fail 0`（驱动侧 `forceDue` / `forceDueUnevaluated` 语义逐字不变）。
- [ ] AC6｜生产载体读数（⛔ 非 fixture；硬规则 4 推论三）：在主检出 `/data/home/yale/work/quay` 用**真实载体 + 真实盘上 sha**、把 `.quay/routine-last-run.json` 拷到临时路径、`runProducer` 换计数桩（⛔ 零模型调用）跑一轮 ⇒ `action:"refreshed"`（不再是 `not-due`）、`producerShaDeclared` / `producerShaOnDisk` 逐字为交接时的实测值（`1f5687…` / `cad127…`；若接手时已被真实轮刷新，则贴当时真实的两值并说明）、`producerRuns:1`；紧接着对同一临时 last-run 再跑一轮 ⇒ `not-due`、`producerRuns` 仍 1。两轮的 `action` 与新键最终值一并贴出。
- [ ] AC7｜新键有界：贴改后 `.quay/routine-last-run.json` 的**键名清单**（不必贴值），证明新增只有 `coldstart-carrier@producer_identity` 与 `coldstart-carrier@producer_identity@attempt` 两个固定键，且连跑多轮后键数不变（⛔ 不是每个 blob 一个键）。

## DoD

- [ ] 机制修在**既有例程内**：`coldstart-carrier-routine.ts` 的身份判读 + ⑤ 的「每观察一次绕过」+ `buildColdstartCarrierRoutine` 的 `forceDue`；⛔ 无新模块、⛔ 无第二调度器、⛔ 无第二生产者、⛔ 不改驱动（`forceDue` 是 `RoutineSpec` 既有字段，`quality-gate-driver.ts` 一行不动）。
- [ ] 单一实现：⛔ 无第二份 `git hash-object` 站点、⛔ 无第二份「签名 → 限速」的 read-modify-write；贴 `grep -c` 证明身份比较与键写入各只一处。
- [ ] 速率上限实测：一次新的生产者 blob 至多一次额外 spawn；同一 blob 回到 interval 限速（AC2 ② 即证）；两轮的 spawn 计数并列贴出。
- [ ] **可复现的新旧 A/B（生产输入，零 spawn）**：以交接时的真实失配状态（载体 `1f5687…` / 盘上 `cad127…` / 上次尝试 1060m 前）为输入，新实现 ⇒ `refreshed`，交接前实现 ⇒ `not-due`，两臂都在主检出的真实输入上跑，读数并列贴出（⛔ 不用 fixture 拷贝代替生产载体）。

## Touches

- plugin/scripts/coldstart-carrier-routine.ts
- plugin/test/coldstart-carrier-routine.test.mjs
- tasks/gap-coldstart-carrier-producer-identity-forces-remeasure.md
