---
id: gap-goal918-flipreset-emits-done-ready-per-landing
title: AC-973 回归护栏唯一仍在增长的分子：flipTaskDone 的 reset→flip 每次落地写一条 done→ready 事件（窗口内
  32/32 都在 0.06–0.09s 内被翻回，是落地内收敛而非落地后回滚）
status: ready
labels:
  - gap
  - defect
  - driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-973
---
## Finding

**本轮读数（2026-12-15T14:11:04Z，AC-973 判据逐字，exit 1）**：

```
acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 13.96pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5% | regressionPerLandedTask: +10.20pp > 1pp | humanInterventionPerLandedTask: +4.55pp > 1pp
```

载体 `.quay/throughput-ab.json`（`generatedAt 2026-12-15T13:28:40.230Z`；`producerBinding.producerSha` = `ec52e0eec42d0f321671c45ac2c3dba5dd465036` = 磁盘 `git hash-object plugin/scripts/throughput-ab.ts` ⇒ 这是**被判读**的载体，不是 exit 3 的「未评估」）。窗口 `2026-12-12T17:00:00.000Z → 2026-12-15T13:28:03.637Z`（68.47h，landed **85**）：

| 护栏 | baseline → candidate | 判定 |
|---|---|---|
| firstLandingRate | 0.704348（81/115）→ 0.564706（48/85） | fail −13.9642pp > 2pp |
| workerRoundsPerTask P50 / P95 | 1 / 3 → 1 / 4 | P50 pass（0%）；P95 fail +33.3333% > 5% |
| regressionPerLandedTask | 0.086207（10/116）→ 0.188235（16/85） | fail +10.2028pp > 1pp |
| humanInterventionPerLandedTask | 0.060345（7/116）→ 0.105882（9/85） | fail +4.5537pp > 1pp |

### 一、四条里三条的分子已经停止增长，只有回归护栏还在长

同一窗口，`.quay/worker-outcome.jsonl` × `.quay/task-status-events.jsonl` 的读数：

- **浪费轮**（多轮任务的非末轮）窗口内 69 条，其中 27 条是 `validated-candidate-stale [base-advanced]`；**最后一条落在 `2026-12-15T01:17:59.922Z`**，即 `gap-fan-in-admission-bounded-by-suite-slots` 落地（`deaa7b547`，`2026-12-15T02:35:38Z`）**之前**。此后到载体读时刻只有 1 条（`2026-12-15T04:02:58.974Z`，`gap-meta-flushbookkeepingcommits` 的 task-introduced red，下一轮即落地），`2026-12-15T04:20:41Z` 之后 **0 条** ⇒ 喂 firstLandingRate / P95 的轮次来源已经停了，这两条护栏现在只等干净落地稀释。
- **人工干预**：landed ∩ `→needs-human` = **9**，与 `2026-12-15T07:39:02Z` 那份载体的 9 相同 ⇒ 分子冻结。
- **回归**：`14`（07:39Z 载体，74 landed）→ **`16`**（13:28Z 载体，85 landed）。**仍在增长**：新增的两条正是 `2026-12-15T09:47:38.547Z`（`gap-meta-roundterminaloutcome`）与 `2026-12-15T10:53:44.776Z`（`gap-meta-checkparkedone`），都发生在下面第四节列出的修复**全部落地之后**。

### 二、窗口内 32 条 done→non-done 事件全部是「落地内收敛」，不是「落地后回滚」

按 actor 分（窗口内全部 `from==="done" && to!=="done"` 事件，共 34 条）：

```
worker-fan-in flipTaskDone reset : 32
cli:3855530                      :  1   (gap-fan-in-lock-recheck-worktree-absent-already-landed, 2026-12-13T17:03:43.636Z)
cli:1136262                      :  1   (GRANDCHILD-REVERTED done→todo, 2026-12-14T16:25:05.625Z，非 landed)
```

对 32 条逐条取「同任务的下一条 `ready→done`（actor `worker-fan-in flipTaskDone`）」的时差：**32/32 落在 +0.062s … +0.091s**，`later flip` 与 `never` 均为 **0** —— 每一条 done→ready 都在约 70 毫秒内被翻回 done。

判据分子（16 个 landed 任务）的构成：**15 个来自这 32 条 reset**，1 个来自上面的 `cli:3855530`。⇒ `regressionPerLandedTask` 的分子 **15/16** 由这个 70ms 的对偶事件贡献；事件率 32/68.47h = **0.467 条/h**。

### 三、机制：`flipTaskDone` 的 `from === "done"` 分支让一次落地写两条事件

`plugin/scripts/worker-fan-in.ts:3414-3434`（由 `gap-fan-in-flip-done-already-done-not-landed`，done 引入，用来解决「已 done 未落地 ⇒ 重跑红在 flip-done ⇒ 卡死到 needs-human」）：读到 worktree 任务文件已是 `done`、而 merge target 还不是 `done` 时，写 **reset 提交**（`tasks: reset <id> done→ready（fan-in 收敛「done 未落地」中间态）`）再写 **flip 提交**（`tasks: 翻 <id> done（driver 机械 fan-in）`），两次提交各 emit 一行 v1 转移事件 ⇒ 一次落地在 `.quay/task-status-events.jsonl` 里留下 `done→ready` + `ready→done` 两条。

载体自己的定义（`guardrails.definitions.regressionPerLandedTask`）逐字是 *"the share rolled back after landing"*。一条 70ms 内被翻回、且从未在 merge target 上成为 `done` 的事件不是「落地后回滚」，它是**一次落地内部的簿记**。当前代价：轮次来源已停、人工干预已冻结之后，回归护栏的分子仍以约 0.47/h 增长。

### 四、为什么先前四条修复都没兜住

- `gap-meta-guardrailsblock` / `gap-meta-buildguardrails`（均 done）：只保证 **guardrails 块存在且可读**；本次四条读数齐全，块不是问题。
- `gap-goal918-firstlanding-guardrail-exited-not-landed-rounds`（done，`b2fdf963f` = `2026-12-15T00:45:48Z`）：修的是**孤儿采纳**那一半，任务体自己写明 `leftover worktree` 那一类从未针对；它动的是**轮次**，不碰 `flipTaskDone` 的事件写入。
- `gap-goal918-blockernote-replays-stale-status-unlands-landed-task`（done，`cfcfbb0e3` = `2026-12-15T09:00:58Z`）：修的是 `projectBlockerToTaskRecord` 把主检出旧快照的 `ready` 回写 develop —— **另一个写入者**。本条的两条 post-fix 实例（09:47:38Z / 10:53:44Z）在它落地之后仍然发生。
- `gap-fan-in-admission-bounded-by-suite-slots`（done，`deaa7b547` = `2026-12-15T02:35:38Z`）：停住了 stale-candidate 那一类浪费轮（见第一节），但不改状态事件对的形状。

<!-- dedup-ref -->
**去重核对（按机制，非症状）**：在飞（todo/ready/needs-human）任务中无一条提到 `flipTaskDone`；`gap-fan-in-flip-done-already-done-not-landed`（done）是引入该分支的任务，`gap-goal918-blockernote-replays-stale-status-unlands-landed-task`（done）修的是另一个写入者，两者都不改「一次落地两条事件」这件事本身。`plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/worker-fan-in.ts --touches plugin/test/worker-fan-in.test.mjs --json` ⇒ `peers: []`（无可合并的开放任务）。

### 五、⛔ 不许怎么做

- ⛔ 不改护栏阈值（2pp / 5% / 1pp）、不改 `buildGuardrails` 的字段与判定、不改候选臂窗口（`2026-12-12T17:00:00Z`）、不改 AC-973 的 criterion。人 2026-12-12 已否决「按原因拆分护栏」（`gap-goal918-human-intervention-guardrail-causes` 的「人的裁定」选项 B = 降低验收强度）。
- ⛔ 也不许在**读侧**过滤这批事件（那只是把同一条「拆分」挪了位置）。要修的是**写侧**：让一次落地只产生一条 `ready→done`。
- ⛔ 不许为换绿补事件、删事件、改历史载体或改 `.quay/task-status-events.jsonl`。

### 六、护栏转绿还需要什么（如实披露，不宣称）

分子冻结后，四条护栏各自还差多少（候选臂窗口起点固定、终点随读时刻前进；当前 1.24 landed/h）：

| 护栏 | 现状 | 转绿所需 |
|---|---|---|
| firstLandingRate | 48/85 | 连续干净首轮落地 ≥ 33 个 |
| workerRoundsPerTask P95 | 4（7 个任务 ≥4 轮） | 分母 ≥ ~140（≈ +53 个单轮落地） |
| regressionPerLandedTask | 16/85 | 分子冻结后 ≥ +82 个干净落地（分子每长 1 需多 ~11 个） |
| humanInterventionPerLandedTask | 9/85 | 分子冻结后 ≥ +43 个干净落地 |

⇒ 本条修完**不等于** AC-973 转绿；它修的是「唯一还在增长的分子」。转绿路径是分子冻结后靠干净落地稀释，**不是**改判据。

## AC

- [x] AC1（读数可复跑）逐字复跑 AC-973 的 criterion，贴 stderr 原文与 exit code（期望 exit 1 且含 `guardrails not satisfied`），并贴载体 `generatedAt` + `producerBinding.producerSha` 与磁盘 `git hash-object plugin/scripts/throughput-ab.ts` 相等的读数（证明被判读，不是 exit 3）。 — 复跑 exit=1，stderr 逐字：`guardrails not satisfied: firstLandingRate: dropped 13.96pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5% | regressionPerLandedTask: +10.20pp > 1pp | humanInterventionPerLandedTask: +4.55pp > 1pp`；载体 generatedAt=2026-12-15T13:28:40.230Z，`producerBinding.producerSha=ec52e0eec42d0f321671c45ac2c3dba5dd465036` == 磁盘 `git hash-object plugin/scripts/throughput-ab.ts`（二者相等 ⇒ 被判读，非 exit 3）。runner 逐字取 `goals/AC-973-*.md` frontmatter 的 criterion 执行（/tmp/ac973-flipreset/run-criterion.js）。 **2026-12-15T15:12Z 复跑（worktree 内，同一 runner）**：exit=1，stderr 同上四条逐字；`git hash-object plugin/scripts/throughput-ab.ts` = `ec52e0eec42d0f321671c45ac2c3dba5dd465036` == 载体 `producerBinding.producerSha`。
- [x] AC2（32/32 与分子构成）用一条可复跑脚本枚举窗口内全部 `from==="done" && to!=="done"` 事件，按 actor 计数，并**先打印前 3 条实际内容再引用计数**（硬规则 2），再对每条 `worker-fan-in flipTaskDone reset` 取同任务下一条 `ready→done` 的时差，贴 `immediate(≤2s) / later / never` 三态计数（期望 32 / 0 / 0）与 landed 分子构成（期望 15 reset + 1 cli）。 — 读数逐字（/tmp/ac973-flipreset/ac2-window-enum.js，窗口 2026-12-12T17:00:00.000Z→2026-12-15T13:28:03.637Z，68.47h，landed 85）：窗口内事件 389 条，`from==="done" && to!=="done"` 共 34 条（先打印的前 3 条见脚本输出：gap-meta-runthroughputabrefreshround 17:18:59.233Z / gap-fan-in-lock-recheck… 17:03:43.636Z / gap-develop-baseline-fix… 00:10:10.659Z）；按 actor：`worker-fan-in flipTaskDone reset` 32、`cli:3855530` 1、`cli:1136262` 1。32 条 reset 取同任务下一条 ready→done 时差：`immediate(≤2s) 32 / later 0 / never 0`，区间 +0.062s…+0.091s。landed 分子构成：landed ∩ regressed = 16 = **15 reset + 1 cli:3855530**（与载体 `candidateRegressedLanded=16` 逐字一致）。 **2026-12-15T15:14Z 复跑（/tmp/ac973-flipreset/ac2-window-enum.mjs）**：窗口内事件 389、done→non-done 34、actor 32/1/1、`immediate(≤2s)=32 / later=0 / never=0`、区间 +0.062s…+0.091s、distinct tasks 17（reset 15 + cli 1 + 非 landed 的 GRANDCHILD-REVERTED 1）⇒ 与上面逐字同读数。
- [x] AC3（负控制：改前必红）改 `plugin/test/worker-fan-in.test.mjs:291` 的那条 `③ reset shape` 断言：`flipTaskDone` 在「worktree 已 done、merge target 未 done」输入下，状态事件序列**必须恰为一条 `ready→done`、零条 `done→ready`**（现有断言逐字钉的是 `["done→ready","ready→done"]`）。把修复回退后复跑同一条断言**必须红**；贴改前/改后两次读数的逐字输出。 — 断言改为 `["ready→done"]`（零条 done→ready）。**改前（把实现回退到 develop 版 `git checkout develop -- plugin/scripts/worker-fan-in.ts`，测试不变）**：`not ok 1 - ③ landing shape`，`+ actual ['done→ready','ready→done']` / `- expected ['ready→done']`。# pass 0 / # fail 1。**改后（修复恢复）**：`ok 4 - ③ landing shape …`，该文件 `# tests 4 / # pass 4 / # fail 0`（整文件 10/10）。 **2026-12-15T15:16Z 复跑（`--test-name-pattern="③ landing shape"`）**：改前 `not ok 1`，错误体逐字 `+ 'done→ready'` / actual `['done→ready','ready→done']`；恢复后 `ok 1`，`# tests 1 / # pass 1 / # fail 0`。
- [x] AC4（修复落地：端状态性质）实现修复，使一次落地对同一任务只 emit 一条 `ready→done`。机制不限（例如：让不一致中间态在失败路径上不残留 / 由 target 侧一次写入 / 两次提交合成一条），但**必须**保持既有契约：每次真实写入的 status 变更仍 emit 一行 v1 事件（⛔ 不是「有变更但不 emit」的静默抑制）。贴实现 diff 与 AC3 的 after 读数。 — 机制 = **一次写入**：收敛时不再 reset 回 ready，任务文件停在 done、落地（ff）把它带到 mergeTarget。实现（worker-fan-in.ts `flipTaskDone` 的 `from === "done"` 分支）：HEAD 的 `tasks/<id>.md` blob 与 landing 内容逐字相同 ⇒ 复用 HEAD（tip 不变，8.9 记的 candidateSha 仍是刚被验过的那棵树）；不同（工作树脏/未提交）⇒ `commitTaskStatusChange` 提交一次**真实**写入并照常 emit。两条路径都只 emit 一条 `ready→done`；旧的两条（reset + re-flip）被整条删除，⛔ 不是「有变更但不 emit」（不存在不 emit 的 status 变更），也 ⛔ 不造空提交（`--allow-empty` 的 message 会声称一次 git 历史里看不见的翻转）。diff：`git diff --stat develop...HEAD` = worker-fan-in.ts +60/−28（含注释）、两个测试文件；AC3 的 after 读数即本条读数。
- [x] AC5（收敛行为不变）同一条测试的收敛断言仍绿——`runMechanicalFanIn` 对「已 done 未落地」的 worktree 必须仍然 `outcome === "landed"`、不红在 flip-done、不走 needs-human；「真落地」仍 skip 不重翻（`plugin/test/worker-fan-in.test.mjs:258` 那条 ONE-event flip 断言保持绿）。贴命令与读数。 — `node --test plugin/test/fan-in-driver-mechanical-orchestration.test.mjs`：AC1+AC3（done-not-landed 重跑收敛，⛔ 不 red at flip-done）、AC2（真落地不重翻，develop ref 不变）、AC4（正常 ready flip，无任何 done→ready reset 提交）三条 `ok`，`# tests 14 / # pass 14 / # fail 0`（整文件）。`plugin/test/worker-fan-in.test.mjs` 的 ③ develop target — ONE v1 event 断言仍 `ok`，整文件 `# tests 10 / # pass 10 / # fail 0`。
- [x] AC6（护栏语义零改动）`git diff` 证明 `plugin/scripts/throughput-ab.ts` 零 hunk（本任务不应改它）；贴 `git diff --stat`，并贴 `git diff -- tasks/` 只有本任务自己的文件。 — `git diff --stat develop...HEAD`：`plugin/scripts/worker-fan-in.ts | 60 +++---`、`plugin/test/fan-in-driver-mechanical-orchestration.test.mjs | 6 ++-`（只改一段指述旧 reset 行为的注释）、`plugin/test/worker-fan-in.test.mjs | 39 ++++--`；`git diff develop...HEAD -- plugin/scripts/throughput-ab.ts | wc -l` = **0**（零 hunk）；`git diff develop...HEAD --name-only -- tasks/` = **只有 `tasks/gap-goal918-flipreset-emits-done-ready-per-landing.md`**（本任务自己的文件；本条不新增/删除任何事件历史，`.quay/task-status-events.jsonl` 未被本任务改写）。
- [ ] AC7（生产载体，落地后）落地后按 AC2 的同一脚本在新的窗口上复跑：`worker-fan-in flipTaskDone reset` 事件数为 0，且 `.quay/throughput-ab.json` 的 `guardrails.regressionPerLandedTask.candidateRegressedLanded` 不再增长（待外部）

## DoD

- 一次落地只写一条 `ready→done`：AC3 的 after 读数在 hermetic 测试里恒真、回退即红（两次读数都贴出）。
- 「已 done 未落地」的收敛性质不被削弱：AC5 的收敛断言仍绿，任务不因本修法重新卡到 needs-human。
- 护栏语义与 AC-973 判据**逐字未改**：AC6 的 `git diff` 零 hunk；本条不新增、不删除任何事件历史，也不改 `.quay/task-status-events.jsonl`。
- 生产读数如实披露：AC7 未落地前不得宣称「回归护栏已修好」；转绿路径（分子冻结 + 干净落地稀释）与第六节的算术写进落地注释，⛔ 不宣称 AC-973 已达成。
- 机械 fan-in 与 scoped 门由 driver 产出，本文不预称其绿。

## 暗轴记录（ADR-007）

该轴仍暗,理由: 本任务只改 flipTaskDone 的一个收敛分支（worker-fan-in.ts 内的状态事件形状，+60/−28 行全在一个已有函数与其注释内），不新增/移动模块、不改 import 图，L_D 依赖结构与 L_G 全局结构的读数本轮没有变化可报；本任务的可判性由 AC3/AC5 的 hermetic 断言（一条 ready→done / 收敛仍 landed）承担

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal918-flipreset-emits-done-ready-per-landing.md
- plugin/test/fan-in-driver-mechanical-orchestration.test.mjs

## Blocker

**2026-12-15T14:55:04.493Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the shipped scope must be exactly the two guardrail-decided ACs, got AC-973,AC-986,AC-987 [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/goal-outcome-contradicted-achieved.test.mjs]
- run_id：wk-prod-anchor
- session_id：a48fdcf6-1497-4f18-924c-240fe51f42d5
