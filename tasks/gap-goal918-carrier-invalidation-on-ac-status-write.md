---
id: gap-goal918-carrier-invalidation-on-ac-status-write
title: GOAL-918 载体的 goalOutcome 必须在 AC 状态变更写路径即失效，而不是等 routine 轮询：实测每次 AC 激活都让
  AC-981 红 2–10 轮（5 次激活、26 条 fail 事件）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-981
---
## Finding

AC-981 的判据读 `.quay/throughput-ab.json` 的 `goalOutcome.notMet`。该列表是 `goals/AC-*.md` 的**派生读数**：`buildGoalOutcome`（`plugin/scripts/throughput-ab.ts`）在**构建时**把当时 `status: active` 的 AC 集合写进载体。载体的唯一写入者是一个**轮询** routine（`plugin/scripts/throughput-ab-refresh-routine.ts`，⑤d due clock `goalOutcomeAcSetForcesRemeasure`，2026-12-13T21:09Z 由 commit `3cd254314` 落地）。

因此存在一个结构性窗口：**AC 状态一变更，载体立刻过期，但没有任何东西在那一刻重写它**。窗口内 AC-981 如实报红（判据没错，载体确实缺项），而这个红没有任何任务/机制承接——meta-driver 每轮重新立案，直到轮询某一轮成功重建载体。

实测读数（`.quay/gate-events.jsonl`，`item_id=AC-981`，按 reason 里 miss 的 AC 归并；一条 episode = 一次 GOAL-918 AC 激活）：

```
AC-982  10 fails  2026-12-13T17:20:35Z → 18:27:38Z  span 67 min
AC-983   8 fails  2026-12-13T22:08:58Z → 23:02:53Z  span 54 min
AC-984   2 fails  2026-12-15T03:26:23Z → 03:39:40Z  span 13 min
AC-985   4 fails  2026-12-15T07:59:47Z → 08:22:02Z  span 22 min
AC-987   2 fails  2026-12-15T11:35:34Z → 11:35:34Z  span <1s（载体 11:35:49Z 重建）
```

AC-981 全部 49 条 fail 事件里有 **26 条**由「激活 → 载体尚未重建」这一窗口产生（其余 23 条是早期「载体根本没有 goalOutcome 块」，已由 done 任务 `gap-goal918-goal-outcome-block` 修好）。

**为什么已有修复没兜住。** `gap-meta-buildthroughputabrefreshtrigger`（done）加的是一只**轮询**时钟：它把失效**变得可见**，但可见性仍被轮询周期界定。该时钟落地后的四次激活（AC-983/984/985/987）**全部**仍报红，AC-983 窗口 54 分钟、AC-985 22 分钟，远大于 `.quay/quality-round.jsonl` 尾部实测的 ~60–90s 轮次间隔——所以「等一轮」不是真实上界，轮询之外还有抑制（durable attempt window / 该轮未评估 routine / 重建失败后的静默）。⛔ 这一段是**假说**，不是结论：任务内必须用实跑读数把它坐实或推翻（见 DoD 第三条）。

**方向（建议，非强制实现细节）**：把失效**同步到状态变更写路径**——AC 状态被写入（激活/达成/撤回）时在返回前留下「载体已失效」的可核标记（时间戳 + 当时 active 集合签名），并让 routine 的 due 判定尊重它：标记比载体新 ⇒ 即使 age / interval / durable attempt window 都还不到期，这一轮也判 due 并重建，重建后消费标记（⛔ 不得退化成每轮无脑重建的 duty cycle）。这样 routine 仍是载体的**唯一写入者**（保持其头部声明的不变量），改动只落在「何时算到期」这一件事上。

⛔ 不改 AC-981 判据、不放宽 `notMet` 语义（它必须仍是「现在 active 的集合」）。

<!-- dedup-ref --> 关联（仅溯源，非前置）：`gap-meta-buildgoaloutcome`（ready）与本任务共享 `plugin/scripts/throughput-ab.ts` 和 `plugin/scripts/throughput-ab-refresh-routine.ts` 两个 Touches；调度器按 Touches 串行即可，语义正交——那条线给「achieved 但被同一载体推翻的 AC」加**新字段**，本任务只改**失效时机**。

## AC

- [x] `node --test plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs` ⇒ 新增测试在临时 workspace（真 `.quay/config.yml` + 真 provider）里建好载体后，**只**经 AC 状态写入路径把某条 GOAL-918 AC 置 `active`（不推进 routine 时钟、不改 `.quay/routine-last-run.json`），断言写路径在返回前留下失效标记且标记携带当时的 active 集合签名；同文件负臂：无状态变更的写入不产生标记。
- [x] `node --test plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs` ⇒ 同一测试文件的第二组：标记比载体新时该轮判 `due` 并重建（age / interval / durable attempt window 都未到期），重建出的 `goalOutcome.notMet` 点名新激活的 AC，且标记被消费（下一轮不再因同一标记判 due）。
- [x] `node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs && node --test plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ 既有 ⑤d 轮询门与 routine 全部行为保持绿：新标记是**补充**入口，durable attempt window 的「失败重测不得变成 duty cycle」语义不变。
- [x] 负控制可红：把实现里的「标记新鲜 ⇒ 判 due」判据删掉后，上面第二条必须红，贴实跑输出（判据能取假，不是恒真）。

## DoD

- [x] 上述四条判据实跑通过，贴命令与输出（含负控制的红）。
- [x] 真实载体 A/B 演练：备份 `.quay/throughput-ab.json` → 从 `goalOutcome.notMet` 手工删掉一条仍 active 的 AC → 记 AC-981 判据此时 fail → 触发状态写入失效路径 → 一轮内判据恢复 pass → 回填或等下一轮重建。贴命令与判据前后的 stderr。
- [x] 归因实跑取代假说：读 `.quay/routine-last-run.json`（`throughput-ab-refresh@goal_outcome_ac_set@attempt`）与 `.quay/quality-round.jsonl`，给出 AC-983 那条 54 分钟窗口「到底是哪一只门没放行」的实测结论；若结论指向的不是本任务建议的标记机制，按实测结论实现，并把偏离写回本任务体（→ 见下面「归因实录」一节）。

## 实现（落点）

- `packages/quay/src/core/goal-outcome-invalidation.ts`（新叶子模块）：`.quay/goal-outcome-invalidation.jsonl` —— 只追加两种事件，`invalidated`（时间戳 + 当时的 active 集合 + 签名 `goals.active=[…]`）与 `consumed`（重建后消费，按**标记自身的 ts** 键控，⛔ 不按时钟比较）。四态读法 `none/pending/consumed/unreadable`（硬规则 3b：读不懂 ≠ 没有）。
- `packages/quay/src/core/goal-store.ts`：`write()` 在**记录落盘之后、返回之前**（staleness 信号同一位置）追加标记；判据是**active 集合成员资格变化** `(prevStatus==="active") !== (nextStatus==="active")`，⛔ 不是 `statusChanged`（create-as-active 也是一次激活，而无成员变更的编辑必须不写标记）。载体本身**不被触碰**——routine 仍是它唯一写入者。
- `plugin/scripts/throughput-ab-refresh-routine.ts`：新增 ⑤e due clock + `goal-outcome-invalidated` trigger 组件（**追加**在既有组件之后，历史拼写逐字不变）；⑧ 的旁路按「每个观察只一次」封顶（把标记 ts 戳进 `@goal_outcome_invalidated@attempt`）；成功重建后消费标记。
- `packages/quay-native/src/goal-store.ts`：re-export（Provider ABI 面）。
- `.gitignore` + `docs/carrier-registry.json`：登记新运行态载体（否则 `carrier-registry-completeness` 在 fan-in 全量套件红）。

以上两个 write-path 侧的追加（staleness 信号、失效标记）在**续做轮**被移到 `goal-store.ts` 的**模块级**函数 `recordGoalStalenessDivergence` / `recordGoalOutcomeInvalidationOnAcWrite`，`write()` 内只留两行调用——原因不是设计变化，而是 `createGoalStore` 的 span 棘轮上界是 900（develop 侧恰好取到 900），函数体内任何新增都会红；模块级是同一文件里既有的、注释（`assertValidTimeoutMs` 上方）里写明过的落点。

该轴仍暗,理由:本次只新增一个仅依赖 node:fs/node:path 的 Core 叶子模块与一处 write() 调用点；plugin/scripts→packages/quay/src 的 import 方向是该文件既有方向，未新增也未反转任何依赖边，L_D/L_G 读数不因本改动变化，故未重测（archguard 索引在本 worktree 不存在，不拿主检出旧索引冒充本树读数）

## 归因实录（DoD 3：AC-983 那 54 分钟是哪一只门没放行）

实测命令（只读生产 `.quay/` 台账，未改其字节）：

```
node -e '<scan .quay/quality-round.jsonl for facts[].name==="throughput-ab-refresh" in [2026-12-13T21:00,23:30]>'
node -e '<scan .quay/gate-events.jsonl for item_id="AC-981" same window>'
cat .quay/routine-last-run.json
```

读数（节选，逐字来自上述文件）：

```
2026-12-13T22:23:43.201Z  action=current  trigger=null
  reason: current: carrier window ended 5.67h ago (<= 6h threshold), producerBinding matches the on-disk producer 49e92f1e52c4 and carrier evaluated:true (a measurement) — nothing spawned
2026-12-13T23:06:46.521Z  action=refreshed  trigger=age
  reason: refreshed: carrier window advanced 2026-12-13T16:43:44.615Z -> 2026-12-13T23:06:06.522Z ... (due by age; was 6.37h old; producer 40349ms)
AC-981 gate events in the episode: 8 × fail (22:08:58 → 23:02:53), next evaluation 23:18:59 pass
全部 70 条 throughput-ab-refresh Fact 中，第一条带 ⑤d 子句的是 2026-12-14T02:23:54Z
routine-last-run.json 当前: throughput-ab-refresh@goal_outcome_ac_set = "goalOutcome.notMet=[AC-968,AC-974,AC-975] goals.active=[AC-968,AC-974,AC-975,AC-987]"，其 @attempt = 1797334512590 (2026-12-15T11:35:12Z)
```

**结论：没放行的是 `age`（`maxAgeHours=6`），而且当时 ⑤d 根本不在正在执行的代码里。**
1. 窗口内 routine 体只被求值 **2 次**：22:23:43（载体 5.67h，未到 6h ⇒ `current`，trigger `null`）与 23:06:46（6.37h ⇒ `trigger=age` 重建）。两次的 reason 都**没有** ⑤d 子句。
2. ⑤d 代码 21:09Z 落地，但第一条带 ⑤d 子句的 Fact 出现在 **2026-12-14T02:23:54Z**——即 AC-983 整条 episode 期间，常驻进程跑的是 ⑤d 之前的代码。首个能看见该陈旧的闸因此是 `age`，不是集合比较。
3. `durable attempt window` **不成立**：22:23 那一轮的动作是 `current`（根本没走到 ⑧ 的 `not-due`），且窗口内没有任何 `failed` 重建（无「重建失败后的静默」）。

**偏离（写回本任务体）**：任务 Finding 里「轮询之外还有抑制（durable attempt window / 该轮未评估 routine / 重建失败后的静默）」这组假说，对该窗口被**推翻**：真实约束是 ①**代码部署滞后**（落地 ≠ 运行）与 ②routine 体的**求值节奏稀疏**（窗口内 87 个 quality round 只有 2 次求值；跨日实测 13–43 分钟一次），而不是 durable window 或静默失败。方向本身仍成立——标记会让 22:23 那一轮就判 due——但标记**不能**消除 ②：标记写在一轮之后，仍要等下一次 body 求值。该残余已在 routine 头部逐字声明（「Residual, named」），⛔ 未用任何额外轮询/无脑重建去掩盖它。

## Evidence

**①-④ 判据（新测试，8 条全绿）**
```
$ node --test --test-reporter=tap plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs
ok 1 - ① — an AC status write appends an invalidation marker carrying the active-set signature, BEFORE the store returns
ok 2 - ② — a marker NEWER than the carrier makes the round DUE with age/interval/⑤d all clean, and the rebuild CONSUMES it
ok 3 - ②b — the literal episode: carrier built BEFORE the activation ⇒ BOTH goal-cycle components force, and the rebuild names the new AC
ok 4 - ③ — a FAILING producer costs ONE spawn per observed marker: the same pending marker does not force twice
ok 5 - ④ — `unreadable` marker carrier is its OWN state and forces nothing; `none` reads clean
ok 6 - ④b — a 0-line / unknown-event marker carrier is `unreadable`, never `none`
ok 7 - ④c — the trigger composite APPENDS the new component: every pre-⑤e spelling is byte-identical
ok 8 - ④d — the marker's signature is the SET (order/duplicates are not content), like ⑤d's own
# tests 8   # pass 8   # fail 0
```

**③ 既有 ⑤d 门与 routine 不回归**
```
$ node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs
# tests 7  # pass 7  # fail 0
$ node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine.test.mjs
# tests 18 # pass 18 # fail 0
$ node --test --test-reporter=tap plugin/test/carrier-registry-completeness.test.mjs
# tests 7  # pass 7  # fail 0
$ node --test --test-reporter=tap packages/quay/test/goal-store.test.mjs
# tests 103 # pass 103 # fail 0
```

**④ 负控制（判据能取假）**：把 `goalOutcomeInvalidationForcesRemeasure` 的「标记比载体新 ⇒ due」判据整段替换成 `return false;` 后重跑同一文件：
```
ok 1 - ① …
not ok 2 - ② …      ← 必须红
not ok 3 - ②b …     ← 必须红
not ok 4 - ③ …      ← 必须红
ok 5..8 …
# tests 8   # pass 5   # fail 3
```
随后从备份恢复该文件，同一命令回到 `# pass 8 # fail 0`。

**DoD 2 — 真实载体 A/B（真实载体字节 + 真 `goals/` + 真 producer，在任务 worktree 内做，⛔ 未改主检出的载体；主检出载体 md5 前后一致 `71553ceb1bc7ce3458684fb8c32c7480`）**
```
backup: <wt>/.quay/throughput-ab.json -> <wt>/.quay/ac981-drill-carrier-backup.json

### AC-981 criterion — baseline: exit=0
stdout: {"verdict":"not-achieved","activeAcs":4,"ciLow":-0.7625419093084584}

notMet before=[AC-968,AC-974,AC-975,AC-987] after=[AC-968,AC-974,AC-975] (deleted AC-987)
### AC-981 criterion — carrier made stale BY HAND: exit=1
stderr: goalOutcome.notMet omits AC-987, still active under GOAL-918

write path ⇒ marker state=pending pending=1
  signature=goals.active=[AC-968,AC-974,AC-975,AC-987,AC-999]
  carrier windowEnd=2026-12-15T11:35:12.988Z markerTs=2026-12-15T12:33:46.113Z

round ⇒ action=refreshed trigger=producer-identity+goal-outcome-ac-set+goal-outcome-invalidated invalidation=consumed
  reason: refreshed: carrier window advanced 2026-12-15T11:35:12.988Z -> 2026-12-15T12:33:46.556Z … (due by producer-identity+goal-outcome-ac-set+goal-outcome-invalidated; was 0.98h old; …; an invalidation marker (goals.active=[AC-968,AC-974,AC-975,AC-987,AC-999]) was written at 2026-12-15T12:33:46.113Z, AFTER the carrier's window ended 2026-12-15T11:35:12.988Z — the carrier predates that AC status write; producer 36658ms)
  rebuilt notMet=[AC-968,AC-974,AC-975,AC-987,AC-999] windowEnd=2026-12-15T12:33:46.556Z

### AC-981 criterion — after ONE round: exit=0
stdout: {"verdict":"not-achieved","activeAcs":5,"ciLow":-0.7555955889674042}
marker after the rebuild: state=consumed pending=0
```
（演练造的 AC-999 记录在演练后删除，worktree `git status` 无 goals/ 残留；载体备份与重建后的载体留档于 `/tmp/ac-inval-drill-*.json`。）

### 续做轮（2026-12-15，worker 第 2 次落地；develop 已并入同行任务 ⑤b）

**上轮 exited-not-landed 的真实原因是本任务自身引入的红，不是相关性问题**：唯一失败项是
`✖ RATCHET 1 — createGoalStore's span is ≤ 900 lines in the real core/goal-store.ts`。
develop 侧该函数 span 恰好是 **900**（即棘轮上界本身），本任务把 27 行失效标记内联进 `write()` ⇒ 927。
**修法（⛔ 不是放宽棘轮）**：把 write-path 的两个 side-carrier 追加整体移到**模块级**函数
`recordGoalStalenessDivergence` / `recordGoalOutcomeInvalidationOnAcWrite`——与该文件已有的
`assertValidTimeoutMs` 同一落点、同一理由（其上方注释写明「棘轮 900 行」正是要求这样做），
`write()` 内只剩两行调用。span 927 → **888**，行为逐字不变（下有两臂探针）。

**并入 develop 的语义冲突**（`plugin/scripts/throughput-ab-refresh-routine.ts`，同行任务 `gap-goal918-producer-identity-bypasses-durable-window` ⑤b 已落地）：
四处 hunk 全部取并集——⑧ 的例外清单/注释改为「⑤d + ⑤b + ⑤e 三者」，bypass 判定改为三变量并联
（`acSetBypassesWindow` / `invalidationBypassesWindow` / `identityBypassesWindow` 全不成立才 `not-due`），
attempt 戳两段并写。⛔ 未丢任一侧。

**续做轮复跑（本轮实测，全部绿）**
```
$ node --test --test-reporter=tap packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs
# tests 6   # pass 6   # fail 0        ← 含 RATCHET 1（createGoalStore span ≤ 900，实测 888）
$ node --test --test-reporter=tap plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs
# tests 8   # pass 8   # fail 0
$ node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs
# tests 7   # pass 7   # fail 0
$ node --test --test-reporter=tap plugin/test/throughput-ab-refresh-routine.test.mjs
# tests 19  # pass 19  # fail 0        ← ⑤b 测试并入后 18 → 19
$ node --test --test-reporter=tap packages/quay/test/goal-store.test.mjs
# tests 103 # pass 103 # fail 0
$ node --test --test-reporter=tap plugin/test/carrier-registry-completeness.test.mjs
# tests 7   # pass 7   # fail 0
```

**④ 负控制（本轮重跑，判据能取假）**：把 `goalOutcomeInvalidationForcesRemeasure` 的「标记比载体新 ⇒ due」判据整段换成 `return false;`：
```
ok 1 - ① …
not ok 2 - ② …
not ok 3 - ②b …
not ok 4 - ③ …
ok 5..8 …
# tests 8   # pass 5   # fail 3
$ git checkout -- packages/quay/src/core/goal-outcome-invalidation.ts    # 逐字节还原（diff -q 通过）
$ node --test …  ⇒  # tests 8 # pass 8 # fail 0
```

**write-path 模块级抽取后的两臂探针（证明搬家未改行为）**
```
after draft-goal AC write, staleness carrier: "<absent>"
goal-store: AC-911 was filed active under GOAL-610 which reads achieved — recorded a goal-staleness signal …
staleness events after divergence write: [{"event":"stale","goalId":"GOAL-610","triggeringAcId":"AC-911","goalStatusAtTime":"achieved"}]
stderr carried the signal line: true
invalidation events: [{"event":"invalidated","goalId":"GOAL-610","acId":"AC-911","from":null,"to":"active","sig":"goals.active=[AC-911]"}]
no-membership edit: markers before=1 after=1 (must be equal)
```

**DoD 2 真实载体 A/B（本轮重跑；在 worktree 内，⛔ 未改主检出载体，md5 前后 `71f3a79598fe0570156d00f9d9f4c7af`）**
```
AC-981 status=achieved goal=GOAL-918
### AC-981 criterion — baseline: exit=0
stdout: {"verdict":"not-achieved","activeAcs":3,"ciLow":-0.7626800188831573}
active GOAL-918 ACs now: [AC-968, AC-974, AC-975]
notMet before=["AC-968","AC-974","AC-975","AC-987"] — deleting AC-968
notMet after=["AC-974","AC-975","AC-987"] (deleted AC-968)
### AC-981 criterion — carrier made stale BY HAND: exit=1
stderr: goalOutcome.notMet omits AC-968, still active under GOAL-918
write path ⇒ marker state=pending pending=1
  signature=goals.active=[AC-968,AC-974,AC-975,AC-999]
  carrier windowEnd=2026-12-15T13:01:41.137Z markerTs=2026-12-15T13:30:26.486Z
round ⇒ action=refreshed trigger=goal-outcome-ac-set+goal-outcome-invalidated invalidation=consumed
  reason: refreshed: carrier window advanced 2026-12-15T13:01:41.137Z -> 2026-12-15T13:30:26.944Z … (due by goal-outcome-ac-set+goal-outcome-invalidated; was 0.48h old; goalOutcome.notMet is [AC-974, AC-975, AC-987] but 4 AC(s) are active now ([AC-968, AC-974, AC-975, AC-999]) — the published block is STALE; an invalidation marker (goals.active=[AC-968,AC-974,AC-975,AC-999]) was written at 2026-12-15T13:30:26.486Z, AFTER the carrier's window ended 2026-12-15T13:01:41.137Z — the carrier predates that AC status write; producer 36618ms)
  rebuilt notMet=["AC-968","AC-974","AC-975","AC-999"] windowEnd=2026-12-15T13:30:26.944Z
### AC-981 criterion — after ONE round: exit=0
stdout: {"verdict":"not-achieved","activeAcs":4,"ciLow":-0.7727127242746753}
marker after the rebuild: state=consumed pending=0
SUMMARY baseline=0 stale=1 after=0 marker=consumed action=refreshed
（演练造的 AC-999 记录在演练后删除，`goals/` 无残留；载体 / routine-last-run / marker 三个运行态文件均回填到演练前状态）
```

### 续做轮（2026-12-15，worker 第 3 次落地）—— develop 侧红点的真实根因与修法

**症状**：fan-in 全量套件红在 `plugin/test/goal-outcome-contradicted-achieved.test.mjs` 的 (d)/(d2)：
`the shipped scope must be exactly the two guardrail-decided ACs, got AC-973,AC-986,AC-987`。
主检出 develop（`03cdecd88`）同样红 ⇒ 不是本任务引入；但 A/B 把它判成 `changed-assertion`
（本任务侧日志多一条 `__PERFILE_FAILURE__` token 签名，基线臂 `resolveRerunCommand` 不产该 token），
子集豁免因此不成立。本轮在 worktree 内复现（修前 6/8）。

**根因（一次 AC 状态写入触发的自指反馈环，正是本任务的主题）**：
`selectContradictedAchievedCandidates` 的作用域谓词原本是**子串**判定
（`criterion.indexOf('guardrails')>=0 && criterion.indexOf('.quay/throughput-ab.json')>=0`）。
AC-987（本读数的 reconciler）自己的判据正文里正好带着这两个子串——`crit.indexOf('guardrails')`
（它自己的作用域过滤）与 `fs.readFileSync('.quay/throughput-ab.json')`——于是
`2026-12-15T13:14:24Z` AC-987 `active→achieved` 的那一刻，它成了自己读数的候选；
而该读数的 DRAFT 按构造携带 `contradictedAchieved: null`（`contradictedAchievedNotMeasured("draft pass…")`）
⇒ 其判据 `exit 3` ⇒ 整条读数 `evaluated:false` ⇒ 下一次 producer 构建（`generatedAt 13:28:40Z`）
把 `goalOutcome.contradictedAchieved` 写成 `null`——被该翻转刚刚认证的字段，14 分钟内自我作废，
且此后每次重建都复述这份缺席。

同一子串谓词还有第二个后果：AC-987 的判据在自己的 `for(const id of achieved)` 循环里把自己再跑一遍。
`2026-12-15T13:37:34Z` 的 goal-round 记到
`not-evaluated (declared): acceptance failed (exit 3) — carrier not evaluated — AC-987 criterion exit 3`，
即一次自 spawn 链（只被进程/资源上限终止）——落在仓库既有的「判据重入」事故类
（`GOAL_ACCEPTANCE_ACTIVE_ENV` 那道闸罩不住「判据自己直接 spawn 判据」，因为那条 spawn 不过 runner）。

**修法（两处同一条规则：按位置判定，不按关键词 —— 硬规则 2）**
- `plugin/scripts/throughput-ab.ts`：作用域谓词改为「criterion **读取** 载体的 guardrail 块」
  （`\.guardrails` / `["guardrails"]` 属性访问），⛔ 不是「正文里出现 guardrails 这个词」；
  `GUARDRAIL_BLOCK_TOKEN` 保留，新增 `GUARDRAIL_BLOCK_READ_RE`。
- `goals/AC-987`（本任务 Touches 新增）：判据里的同一处作用域过滤同步改成同一规则
  （经 `quay goal write --criterion --root <worktree>` 写入，`origin` 原样回传）。

**读数（全部本轮实测）**
```
# 作用域（producer 自己的 reader 读真 goals/）
OLD: AC-973,AC-986,AC-987      ← 修前（AC-987 自指）
NEW: AC-973,AC-986             ← 修后

# 目标文件：修前 6/8（(d)/(d2) 红）→ 修后
$ node --test --test-reporter=tap plugin/test/goal-outcome-contradicted-achieved.test.mjs
# tests 8   # pass 8   # fail 0

# AC-987 判据三臂（fixture carrier；AC-987 自身 achieved —— 自跑臂正是修前递归的那条）
PASS  carrier names AC-973 (AC-987 itself ACHIEVED — the self-run arm)  exit=0  1697ms
      stdout: {"achievedJudged":2,"notMet":[],"contradictedAchieved":["AC-973"]}
PASS  carrier omits AC-973                                              exit=1
PASS  carrier never measured the field                                  exit=3

# 真实载体读数（producer 只读；⛔ 未写主检出载体）
$ node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay \
    --carriers-root /data/home/yale/work/quay --out /tmp/ac987-prod-probe2.json --no-write --json
evaluated: true  guardrails.evaluated: true  satisfied: false
contradictedAchieved: ["AC-973"]      ← 修前该字段为 null（自指 ⇒ 未评估）
notMet: ["AC-968","AC-974","AC-975"]  ← 语义未动（仍是 active 集）
violations: ["firstLandingRate","humanInterventionPerLandedTask","regressionPerLandedTask","workerRoundsPerTaskP95"]

# 同一份真实产出文档 + 重新锚定后的 shipped 判据：exit=0（13592ms，⛔ 无自 spawn）
{"achievedJudged":2,"notMet":["AC-968","AC-974","AC-975"],"contradictedAchieved":["AC-973"]}

# 回归面（本轮全绿）
plugin/test/throughput-ab.test.mjs                                          # tests 66 # pass 66
plugin/test/throughput-ab-refresh-routine.test.mjs                          # tests 19 # pass 19
plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs   # tests 7  # pass 7
plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs        # tests 8  # pass 8
plugin/test/goal918-carrier-criteria-three-state.test.mjs                   # tests 18 # pass 18
packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs # tests 6 # pass 6
```
（`plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs` 在本会话外壳里因环境变量
`QUAY_GOAL_ACCEPTANCE_ACTIVE=1` 命中重入闸而 2/4 红；`env -u` 后 4/4 绿，且该文件不 import 本改动的
任何模块 —— 非本改动引入。）

**对 AC/DoD 的影响**：本任务四条 AC 与三条 DoD 的判据不变、仍全部实跑通过；本轮新增的是一处
**使 develop 转绿所必需的修复**，它与本任务同源（载体派生读数被一次 AC 状态写入作废），不改变本任务
的验收边界。

## Touches

- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/throughput-ab.ts`
- `packages/quay/src/core/goal-outcome-invalidation.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay-native/src/goal-store.ts`
- `.gitignore`
- `docs/carrier-registry.json`
- `plugin/test/throughput-ab-carrier-invalidation-on-ac-status.test.mjs`
- `tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md`
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`

## Blocker

**2026-12-15T14:36:51.681Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md
CONFLICT (content): Merge conflict in tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：e93234ca-a8bb-400c-8f12-30c1156e317c

**2026-12-15T13:35Z — 本轮已解除**：上面那条红就是 `createGoalStore` 的 span 927 > 900；把两个 write-path side-carrier 追加移到模块级函数后 span = 888，同一套件项转绿（见 Evidence「续做轮」）。

## Needs-Human

**执行 2026-12-15T14:36:51.900Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：step=merge-develop: Auto-merging tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md
CONFLICT (content): Merge conflict in tasks/gap-goal918-carrier-invalidation-on-ac-status-write.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：e93234ca-a8bb-400c-8f12-30c1156e317c
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-goal918-carrier-invalidation-on-ac-status-write-wk-prod-anchor.log

---
_2026-12-16T13:25:41.393Z_: **2026-12-16T13:4xZ 续做准备（人授权）**：保留的 worktree `/data/home/yale/work/quay-worktrees/gap-goal918-carrier-invalidation-on-ac-status-write` 已收干净 —— ① 先前遗留的 `UU tasks/…` 冲突已按「任务文件逐 hunk 取并」合并（保留 develop 的 status/Needs-Human + 分支的解除记录）；② `git merge develop` 已合到 develop tip `1eb1d6679`，冲突处理：`throughput-ab.ts` 与 `goals/AC-987` 取 develop 侧（develop 的 3395795e6/01:34 比分支 9209de17f/22:16 更新，是同一缺陷的后续判定），`throughput-ab-refresh-routine.ts` 的 ⑤e 导入取语义并集（develop 的 `GOAL_OUTCOME_VERDICTS` + 分支的 invalidation 四个符号）；③ 合并后 `npx tsc --noEmit` 逐包 exit 0。⇒ 经 CAS `--expect-status needs-human` 转 `ready`，按**续做**（reuse 该 worktree，⛔ 不重建）派发。
