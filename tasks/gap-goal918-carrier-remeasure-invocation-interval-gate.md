---
id: gap-goal918-carrier-remeasure-invocation-interval-gate
title: GOAL-918 AC-977：载体重测例程只在 driver 的 120m 间隔闸放行时才被调用（轮内第 17/18 位、单条看门狗
  30min）——生产载体实测 8.5h 零次重测，判据红无承接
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

**（一）判据红读数（`2026-12-16T08:10Z`，在主检出 `/data/home/yale/work/quay` 对生产载体实跑 AC-977 判据原文，逐字）**

```
carrier was produced by plugin/scripts/throughput-ab.ts@bf5238f67e31 but the producer on disk is a070d64ff83e -> re-measure before judging any AC against this carrier
exit=1
```

载体 `.quay/throughput-ab.json`：`generatedAt=2026-12-15T19:53:10.389Z`、`producerBinding.producerSha=bf5238f67e3145ab79e21a12080dc374a17ff20d`；磁盘生产者 `plugin/scripts/throughput-ab.ts` = `a070d64ff83e3a5387e46040122acb90772a98b9`（commit `f052e350f`，作者时间 `2026-12-16 07:17:51 +0800`；主检出该文件 mtime `2026-12-15T23:45Z`，即绑定关系从这一刻起不成立）。

`.quay/gate-events.jsonl` 的 AC-977 判词：`pass 2026-12-15T23:44:32.383Z` → `fail 2026-12-16T07:51:53.079Z / 08:06:52.354Z / 08:12:22.397Z / 08:14:03.268Z`。载体由旧生产者写出已有 8.5h，**没有任何机制在给它换读**。

**（二）机制：重测例程不是「跑得慢」，是「没有被调用」**

`throughput-ab-refresh` 的**唯一生产调用点**是 quality driver 的例程表主循环（`plugin/scripts/quality-gate-driver.ts:4229` 起）：

```js
for (const r of routines) {
  const state = { now: Date.now(), lastRun: lastRun[r.name] };
  if (!scheduleIsDue(r.schedule, state)) continue;   // ← 唯一的门，纯 interval
  lastRun[r.name] = state.now;
  ...
```

而该例程的 `schedule` 是 `{ kind: "interval", minutes: 120 }`（`plugin/scripts/throughput-ab-refresh-routine.ts:1346`）。⇒ **AC-977 的 ⑤b 身份闸、⑤c 测量闸、⑤d AC 集闸全部写在 `runThroughputAbRefreshRound` 内部；这道纯 interval 门一说「未到」，整个函数一次都不会被调用**，那些闸也就一次都执行不到。

两个方向上的实测（同一张表里各一条）：

1. **间隔闸**：`.quay/quality-round.jsonl` 里 `throughput-ab-refresh` 的 Fact 只出现在 `18:04:59 / 18:59:24 / 19:53:11 / 22:35:54 / 23:02:51`（这几轮的 `round` 都等于 `1` —— driver 重启后内存 `lastRun` 为空 ⇒ 全 due）与 `22:02:16`（`round:143`，距上次调用满 120m 才到）。**最后一条 Fact：`2026-12-15T23:02:51.168Z`，`action:"current"`、`trigger:null`、`producerIdentity:"match"`**（当时载体确实绑当时的磁盘 blob）。此后到 23:45Z 主检出换成新 blob 之间，driver 又跑了 47 轮（轮号 1→49 逐条在），`throughput-ab-refresh` **一条 Fact 都没有**。
2. **轮内串行尾部**：23:45:56Z 之后 `.quay/quality-round.jsonl` **没有任何记录**（末条 `2026-12-15T23:45:56.125Z`，读于 08:14Z），而 `outer-round` / `worker-round` / `promotion-round` 一直写到 23:51–23:52Z ⇒ anchor 在 23:52Z 前后整体消失（`anchor.json` 的 takeover：前一 pid `4091261` 无 exit 记录），`2026-12-16T07:46:32Z` 才重启。重启后首轮（`lastRun` 为空 ⇒ 18 条例程全 due）按**表序**串行执行，`throughput-ab-refresh` 是第 **17/18** 条（23:02:51Z 那轮的 18 条 Fact 次序可查）。08:15Z 时该轮只开始了第 6 / 8 / 9 / 10 条（`.quay/routine-last-run.json`：`freshness-refresh` 07:49:07Z、`arch-discovery` 与 `discovery-method` 07:53:29Z、`open-semantic-discovery` 08:06:45Z），而 `throughput-ab-refresh` 仍是 `1797364352608`（= `2026-12-15T19:52:32Z`）。单条例程看门狗缺省 30min（`ROUTINE_WATCHDOG_MS_DEFAULT`，`quality-gate-driver.ts:482`）⇒ 一轮的**最坏**时长 ≈ 18 × 30min ≈ 9h，而重测排在第 17 位 ⇒ 它的延迟上限是「另外 17 条例程的时长之和」。

⚠️ 读数边界（硬规则 4c）：一轮若**从未跑完**，它的 Facts 就不会落盘，所以「没有 Fact」本身不严格等于「没被调用」。上面第 1 条取的是**有完整轮记录**的窗口（22:02 / 22:35 / 23:02 三轮的 18 条 Fact 都在），第 2 条取的是「轮根本没写出来」这一独立读数——两条证据分别针对两道门，不互相冒充。

**（三）为什么这不是「等下一轮就好」**

判据是逐时刻性质。从「磁盘生产者变了」到「重测真的跑了」之间，AC-977 **必然**红，而红窗长度由**别的例程**决定：①同一 driver 实例内剩余的 ≤120m 间隔；②重启后的表位（17/18）；③anchor 死亡期间无上限（本次 8.5h）。三样都不在判据能约束的范围内 ⇒ 红窗没有上界，也没有 todo/ready 任务承接（本轮由 goal driver 立案）。

**（四）早先的 done 任务为什么没兜住（不是重复立案）**

`gap-goal918-producer-identity-bypasses-durable-window`（done，`goal_ac: AC-977`）把 ⑤b 做成与 ⑤d 同构的**状态变更触发**：每观察到一个新的磁盘生产者 blob，绕过例程**内部**的 ⑧ 持久尝试窗口一次。它修的是「例程跑了、但被自己的 120m 尝试窗口挡住 spawn」。**它修不到例程之前的那道门**：`scheduleIsDue` 说未到时 `runThroughputAbRefreshRound` 根本不被调用，⑤b 的签名比对也就不发生——实测 `.quay/routine-last-run.json` 的 `throughput-ab-refresh@producer_identity` 仍停在 `producerIdentity=mismatch producerSha=bf5238f67e3145ab79e21a12080dc374a17ff20d`、`@attempt=1797352003444`（`2026-12-15T16:26:43Z` 的旧读数），本轮的新 blob `a070d64` 从未被记进签名。⇒ 该修复在生产上**不可达**：改对了函数，没改调用时机。

同族对照（仅溯源）：`gap-goal918-carrier-invalidation-on-ac-status-write`（needs-human，`goal_ac: AC-981`）的 Finding 已记下「等一轮不是真实上界」；它处理「载体何时**失效**」，本任务处理「失效之后**重测何时被调用**」，语义正交，Touches 有重叠（`throughput-ab-refresh-routine.ts`），由调度器按 Touches 串行即可。

**（五）方向（建议，非强制实现细节）**

给例程一条**自己的调用时机**，而不是寄居在别人的间隔与表序上：把 ⑤b/⑤c/⑤d 的判定抽成一个**廉价、零 spawn、可每轮求值**的谓词（一次载体 JSON 读 + 一次 `git hash-object`，与 `producerIdentitySignature` 共用同一份实现，⛔ 不各写一份比较逻辑），由 driver 在**每轮开头**、在任何需 spawn 的例程之前求值：
- 谓词为真 ⇒ 本轮**无条件调用**该例程（绕过 `scheduleIsDue`）；spawn 频率仍由例程内部的 ⑧ 窗口 +「每 blob 一次」的签名戳封顶 ⇒ 不引入风暴；
- 谓词为假 ⇒ 行为与今日逐字相同（间隔未到就不调用）；
- 轮记录带 `forceDueRoutines: string[]`（`[]` = 求值过且无强制项；字段缺席只可能是本实现之前写下的旧记录，⛔ 两者不同形）。

⛔ 不改 AC-977 判据；⛔ 不改生产者 `plugin/scripts/throughput-ab.ts`；⛔ 不新增载体；⛔ 不把 `max_age_hours` / `interval` 阈值改小充数（那是把读数改好看，不是把时机接上）。例程仍是该载体的唯一写入者。

<!-- dedup-ref --> 关联（仅溯源，非前置）：`gap-anchor-transient-scope-has-no-restart-policy`（todo）与本任务共享 `plugin/scripts/driver-runtime.ts`（kernel 共享面），语义正交——那条线管 anchor scope 的重启策略，本任务管例程被调用的时机；按 Touches 串行即可，不合并。

## AC

- [x] AC1 正臂+负臂：`node --test --test-reporter=tap plugin/test/quality-gate-driver-force-due.test.mjs` ⇒ `# fail 0`。用例 A：临时 workspace（**真** `.quay/config.yml`，同 `makeWorkspace()` 建法）里放一个 `producerBinding.producerSha` 与 fixture 生产者 blob **不同**的载体，并把 `.quay/routine-last-run.json` 的 `throughput-ab-refresh` 置于 60s 前（120m 间隔**未到**）；跑**一轮** `runResidentQualityGateLoop({ once: true })`（表里是**真** `throughput-ab-refresh` routine，生产者经 `--producer`/`producerArgv` 注入 fixture 脚本）⇒ 该轮记录必须含 `throughput-ab-refresh` 的 Fact 且 `action:"refreshed"`、spawn **恰好 1 次**、载体字节已绑定新 blob。用例 B（负臂）：同一 fixture 但载体绑定与磁盘一致 ⇒ 该轮 **零 spawn**，且该轮记录里**没有** `throughput-ab-refresh` 的 Fact（间隔未到就不得无端调用）。新测试文件必须按 `scripts/test.sh` 头注释的约定带 `@test-group` 标注。
- [x] AC2 时机（不是「跑得快」）：同一文件的用例 C —— routine 表里在 `throughput-ab-refresh` **之前**放一条 `sleep 2000ms` 的兄弟例程，一轮内断言载体重测完成时刻早于兄弟例程结束时刻至少 1s（载体 mtime `< 兄弟结束时刻 − 1000ms`）⇒ 强制调用的例程在轮的**头部**跑，⛔ 不排在尾部等兄弟跑完。取假：把强制调用放回表位（等价今日实现）⇒ 本用例必须红，贴红输出。
- [x] AC3 无风暴（每 blob 一次）：同一文件的用例 D —— 重测成功后、间隔仍未到的连续 3 轮 ⇒ 零新增 spawn；再把 fixture 生产者换成**第三个** blob ⇒ 下一轮再 spawn **恰好一次**（累计 2），且同一 blob 的第 2 轮不再触发。
- [x] AC4 可观测（硬规则 3b）：同一文件的用例 E —— 无强制项的轮记录带 `forceDueRoutines: []`（**在场且为空**）；有失配的轮带 `["throughput-ab-refresh"]`；⛔ 两者都不得以「字段缺席」表示（缺席只可能是本实现之前写下的旧记录）。

## DoD

- [x] AC1–AC4 实跑通过，贴命令与 tap 摘要（`# pass` / `# fail 0`）。
- [x] 取假实跑：把 driver 的强制调用判定短路成 `false`（= 今日实现）⇒ AC1 正臂与 AC2 必须红；贴输出；恢复实现后同一命令回 `# fail 0`。
- [x] 真实落地（不是只调单元函数）：临时 workspace 里用**真** `.quay/config.yml` + 真生产者脚本跑**真** `runResidentQualityGateLoop({ once: true })`，贴该轮记录与前后载体 `producerBinding.producerSha`（旧 blob → 新 blob），证明确实是「driver 的一轮把载体换读了」，而不是测试直接调 `runThroughputAbRefreshRound`。
- [x] 回归面：既有 `plugin/test/throughput-ab-refresh-routine.test.mjs`、`plugin/test/ac978-throughput-round-witness.test.mjs`、`plugin/test/ac979-carrier-measurement-witness.test.mjs`、`plugin/test/quality-gate-driver-loop-watchdog.test.mjs` 全绿（新门是**补充**入口，⑧ 窗口与「每 blob 一次」语义不变）。
- [ ] 生产见证 ⛔ 不是本任务的 checkbox：落地后由 AC-977 判据自身在下一轮 goal driver 复验。worker ⛔ 不读、⛔ 不写主检出 `.quay/throughput-ab.json`（该载体唯一写入者是例程）；本任务不以「主检出载体已绑定」自证 done。（待外部）

## Touches

- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/quality-gate-driver-force-due.test.mjs`
- `tasks/gap-goal918-carrier-remeasure-invocation-interval-gate.md`

## Needs-Human

**执行 2026-12-16T08:22:16.515Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[生产见证 ⛔ 不是本任务的 checkbox：落地后由 AC-977 判据自身在下一轮 goal driver 复验。worker ⛔ 不读、⛔ 不写主检出 `.quay/throughput-ab.json`（该载体唯一写入者是例程）；本任务不以「主检出载体已绑定」自证 done。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
- **2026-12-16T13:22Z 解除（CAS `--expect-status needs-human` → `ready`）**：命中的该项已按 gate 约定在行末标注`（待外部）`，因此不再被 `unsatisfiableUnannotatedAc` 拦截、任务回到可派发池；该标注只表示「证据在当前执行面之外」，**不构成 done 证据**。

## Evidence

### AC1 — 正臂 + 负臂（真 loop、真 config、真生产者脚本）

```
$ node --test --test-reporter=tap plugin/test/quality-gate-driver-force-due.test.mjs
✔ AC1 正臂 — 生产者 blob 失配 ⇒ 120m 间隔未到也调用例程并重测（恰好 1 次 spawn） (70.223416ms)
✔ AC1 负臂 — 绑定与磁盘一致 ⇒ 该轮零 spawn 且没有 throughput-ab-refresh 的 Fact (17.094731ms)
✔ AC2 时机 — 强制例程在轮的**头部**跑：载体重测完成早于兄弟例程结束 1s 以上 (2056.625934ms)
✔ AC3 无风暴 — 每个 blob 只 spawn 一次；第三个 blob 再 spawn 恰好一次（累计 2） (127.423647ms)
✔ AC4 可观测 — forceDueRoutines 在场：无强制项 [] / 有失配 [throughput-ab-refresh] (71.943445ms)
# tests 5
# pass 5
# fail 0
```

### AC2 — 取假实跑（强制调用放回表位 ⇒ 红）

```
$ node --test --test-reporter=tap --test-name-pattern='AC2 时机' plugin/test/quality-gate-driver-force-due.test.mjs
not ok 1 - AC2 时机 — 强制例程在轮的**头部**跑：载体重测完成早于兄弟例程结束 1s 以上
  error: '载体重测完成于 1797427891688.8882，必须早于兄弟结束时刻 1797427891651 至少 1s（差值 -37.88818359375ms）'
# pass 0
# fail 1
```

### DoD 取假实跑（driver 的强制调用判定短路成 false = 今日实现 ⇒ AC1 正臂与 AC2 红）

```
$ node --test --test-reporter=tap --test-name-pattern='AC1 正臂|AC2 时机' plugin/test/quality-gate-driver-force-due.test.mjs
not ok 1 - AC1 正臂 — 生产者 blob 失配 ⇒ 120m 间隔未到也调用例程并重测（恰好 1 次 spawn）
  error: '⛔ 间隔未到 ≠ 可以静默不调用：强制的例程必须留下 Fact'
not ok 2 - AC2 时机 — 强制例程在轮的**头部**跑：载体重测完成早于兄弟例程结束 1s 以上
  error: '强制例程真的跑了并重测（⛔ 没跑 ⇒ 下面的时间断言空转）'
# pass 0
# fail 2
```

恢复实现后同一命令回 `# fail 0`（见 AC1 段）。

### 真实落地（真 `runResidentQualityGateLoop({ once: true })`，真 `.quay/config.yml`，真生产者脚本）

```
loop exit code: 0
durable window BEFORE round (60s old, 120m interval NOT due): 2026-12-16T13:31:56.148Z
forceDueRoutines: ["throughput-ab-refresh"] forceDueUnevaluated: []
spawns: 1
carrier producerBinding.producerSha  BEFORE: bf5238f67e3145ab79e21a12080dc374a17ff20d
                                    AFTER : 3c9adff43487a86eac7c336f64ff6c260401e8ed
round record (facts):
  - throughput-ab-refresh | verified | "refreshed" | refreshed: carrier window advanced 2026-12-16T12:31:56.137Z -> 2026-12-16T13:32:56.176Z and producerBinding bf5238f67e31 -> 3c9adff43487 (due by producer-identity; was 1h old; ...)
  - goal-outcome-disposition | not-evaluated | "no-goal-outcome" | ...
```

### 回归面（既有例程/载体/看门狗测试全绿）

```
$ node --test --test-reporter=tap plugin/test/quality-gate-driver-loop-watchdog.test.mjs \
    plugin/test/quality-gate-driver.test.mjs plugin/test/throughput-ab-refresh-routine.test.mjs \
    plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs \
    plugin/test/ac978-throughput-round-witness.test.mjs plugin/test/ac979-carrier-measurement-witness.test.mjs \
    plugin/test/goal-driver-s02.test.mjs plugin/test/goal-driver-s05.test.mjs plugin/test/goal-driver-s09.test.mjs \
    plugin/test/goal-driver-s11.test.mjs plugin/test/goal-driver-s20.test.mjs \
    plugin/test/goal-ring-stop-cooperation.test.mjs plugin/test/goal-triage.test.mjs
# tests 212
# pass 212
# fail 0
```

### scoped 门（driver fan-in 的同一条命令）

```
$ bash scripts/test.sh --for-task gap-goal918-carrier-remeasure-invocation-interval-gate --allow-thin
ℹ tests 147
ℹ pass 147
ℹ fail 0
exit=0   （含 scoped static-check 全绿）
```

## ADR-007 暗轴记录

- 该轴仍暗,理由:本任务只改 driver 的调用时机（一个 on-disk 谓词 + 每轮求值 + 轮记录字段）与测试，不新增模块、不改包/依赖结构、不改并发或生产默认；L_D/L_G 图与改前相同，故无可采的数值读数。
