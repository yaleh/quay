---
id: gap-goal918-blockernote-replays-stale-status-unlands-landed-task
title: AC-973 四条护栏越线的共同上游：exited-not-landed
  注记（projectBlockerToTaskRecord）从主检出旧快照整文件回写 status，把刚翻 done 的任务在 develop 上打回
  ready（62 条注记/61 条写 ready、30 条 fan-in reset、14 个 landed 任务被计成回归）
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

**本轮读数（2026-12-15T07:59:48Z，AC-973 判据逐字）**：exit 1

> acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 20.43pp > 2pp | workerRoundsPerTask.P95: +33.33% > 5% | regressionPerLandedTask: +10.30pp > 1pp | humanInterventionPerLandedTask: +6.13pp > 1pp

载体 `.quay/throughput-ab.json`（`generatedAt 2026-12-15T07:39:02.464Z`；`producerBinding.producerSha` 与磁盘 `git hash-object plugin/scripts/throughput-ab.ts` 一致 ⇒ 这是被判读的载体，不是 exit 3 的「未评估」）：`guardrails.evaluated:true`、`satisfied:false`、`guardrails.window` 与 `candidate.windowStart/End` 逐字相同（`2026-12-12T17:00:00.000Z → 2026-12-15T07:38:26.020Z`），五条读数无 null：

| 护栏 | baseline → candidate | 判定 |
|---|---|---|
| firstLandingRate | 0.704348（81/115）→ 0.5（37/74） | fail −20.4348pp > 2pp |
| workerRoundsPerTask P50 / P95 | 1/3 → 1/4 | P50 pass（0%）、P95 fail（+33.3333% > 5%） |
| regressionPerLandedTask | 0.086207（10/116）→ 0.189189（14/74） | fail +10.2982pp > 1pp |
| humanInterventionPerLandedTask | 0.060345（7/116）→ 0.121622（9/74） | fail +6.1277pp > 1pp |

`guardrails` 块本身已由 `gap-meta-guardrailsblock` / `gap-meta-buildguardrails`（均 done，`goal_ac: AC-973`）补齐：块存在、`evaluated:true`、窗口绑定候选臂、无 null。**本任务⛔ 不重复补块**，处理的是喂给这五条读数的一条上游机制。

### 一、缺口：一条簿记注记把「本轮刚翻 done 的任务」在 develop 上改回 ready

`plugin/scripts/worker-driver.ts:2588` `projectBlockerToTaskRecord` 的职责是把 exited-not-landed 的原因投影到任务记录（看板可见，`gap-worker-blocker-reason-invisible-on-the-board` 建立）。它的实现是**整文件 read-modify-write 主检出工作树副本**：

- `:2604` `raw = fs.readFileSync(path.join(root, rel))` —— `root` 是**主检出**（`:9837` `rootDir = path.resolve(root)`），不是 worktree、不是 develop；
- `:2628` / `:2638` 把主检出那份 `split.frontmatterRaw`（含 `status:`）**原样**写回，只追加/清除 `## Blocker`；
- `:2617` `commitTaskFile(root, rel, message)` + `:2618` `syncDocDevelopBidirectional(root)` ⇒ 这份**旧快照**被推到 develop。

主检出落后 develop（`syncDevelopToDoc` 未跑，CLAUDE.md 已记录该条件）时，主检出副本的 `status:` 还是上一轮的 `ready`，而 develop 上同一任务已被本轮机械 fan-in 翻成 `done`。于是这条「记录未落地原因」的注记**把 landed 的 done 改回 ready**。

**生产载体读数（窗口 = AC-973 候选臂窗口，全部在 develop 上可复算）**：

| 量 | 读数 |
|---|---|
| `tasks: <id> 记录未落地原因（worker exited-not-landed）` 提交 | **62** |
| 其中任务文件 `status:` 为 `ready` | **61** |
| `tasks: reset <id> done→ready（fan-in 收敛「done 未落地」中间态）` 提交 | **30** |
| `.quay/task-status-events.jsonl` 的 `done→non-done` 事件 | **32**（其中 **30** 条 `actor.id="worker-fan-in flipTaskDone reset"`） |
| 上述事件落在 guardrail 的 landed 集内 ⇒ `regressionPerLandedTask` 分子 | **14** |

**逐字实例（`gap-task-store-read-authority-develop-ref`，同一秒两个提交）**：

```
b302e9057  tasks: 翻 gap-task-store-read-authority-develop-ref done（driver 机械 fan-in）              status: done
b2eb3b350  tasks: gap-task-store-read-authority-develop-ref 记录未落地原因（worker exited-not-landed）  status: ready
```

`b2eb3b350` 的第一父是**另一条任务**的注记提交（`0061b3ad8`）——它写回的是主检出当时那份 `ready`。该任务在窗口内把这个循环跑了 **3 次**（develop 上成对出现 `f5ca3dbf9/ace7ec633`、`82a669141/01ddec436`、`f7a759363/3eda4ed72`）。

### 二、一条机制同时喂饱四条护栏

1. **regressionPerLandedTask**：`flipTaskDone`（`plugin/scripts/worker-fan-in.ts:3353-3365`）的 reset 只在「worktree 说 done ∧ mergeTarget 不是 done」时触发，而这个状态正是上面那条注记制造出来的。30 条 reset 全部进 `task-status-events`，被 `buildGuardrails` 的 `from==='done' && to!=='done'` 读成「落地后被回滚」⇒ 14/74。**reset 发生的那一刻任务并没有落地**（reset 的结构性前提就是 mergeTarget 不是 done）⇒ 这不是「落地后回归」，而是本条注记制造的假 `done`/假 `ready` 记录被回归计数器读了进去。
2. **workerRoundsPerTask P95 / firstLandingRate**：任务被打回 ready ⇒ 再派一轮 ⇒ 同一任务多轮。窗口内 `.quay/worker-outcome.jsonl` 非重构记录按任务聚合：**75 个任务有轮、37 个 >1 轮**（`gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state` 10 轮、`gap-task-store-read-authority-develop-ref` 7 轮、`gap-develop-baseline-fix-20261214t1839z` / `gap-fan-in-admission-bounded-by-suite-slots` 3 轮）；guardrail 的 landed∩dispatched=74 中首轮落地仅 37 ⇒ 0.5。
3. **humanInterventionPerLandedTask**：多轮 ⇒ 触「连续 3 次 exited-not-landed」重试上限 ⇒ `ready→needs-human`（9/74）。12 条 needs-human 事件中至少 2 条（`14:42:39Z` fmtnum、`15:01:07Z` write-state）发出时 develop 上该任务仍 `ready`，即写入面同样没与 develop 对齐。

### 三、为什么先前的修复没有守住

`gap-worker-blocker-reason-invisible-on-the-board`（done）建立了这条通道，裁定「exited-not-landed ⇒ 写/更新 `## Blocker`」；`gap-develop-bookkeeping-churn-inflates-fan-in-base-advances`（done）随后把同一轮的派生注记合成一条 commit（`deferCommit`）。两者都没有处理**写入快照的身份**：合批只减少提交数，读-改-写仍是「主检出整文件」。通道建成了、注记可见了，但它每次可见都把 landed 状态回放成旧的 `ready`。

### 四、残留（⛔ 不得改判据换绿）

本任务修的是**机制**：修好后不再产生新的假 `done→ready`。但 `.quay/throughput-ab.json` 是从既有 `.quay/task-status-events.jsonl` **重算**的，窗口内已记录的 14 个 landed 任务的回归读数不会因修代码而消失。同一窗口要进护栏界内还差（按立案读数算）：

- `firstLandingRate` 需 ≥0.684 ⇒ 从 37/74 起，需要 **≥43 次连续首轮落地且窗口内不再出现多轮任务**；
- `workerRoundsPerTask.P95` 需 ≤3.15 ⇒ 需要 **≥65 个 ≤3 轮的任务**进入分母；
- `humanInterventionPerLandedTask` 需 ≤7.03% ⇒ 需要 **≥54 个无干预落地**。

⇒ 该窗口收敛只能靠**继续积累干净落地**，或走 `AC-980` / `AC-919` 已写明的「延长窗口 / 重冻基线」协议，或人裁定 —— **⛔ 不是本任务可以单方面重锚窗口起点、改阈值、改 `buildGuardrails` 的回归口径或重写 AC-973 的 criterion**。

### 五、旁证（不是本任务的 AC）

生产载体 `.quay/task-status-events.jsonl` 里出现 `taskId="GRANDCHILD-REVERTED"` 的 `done→todo` 记录（`2026-12-14T16:25:05.625Z`，`actor.id="cli:1136262"`）—— 夹具形态的任务 id 写进了生产状态载体。它不在 landed 集里，因此不影响本轮五条读数；仅作观察记录，修不修另案。

## AC

- [x] AC1（机制与归属指名，可复算）：命令（窗口 = `2026-12-12T17:00:00Z → 2026-12-15T07:38:26Z`，判据 = 提交/事件的 epoch 时间戳落在窗口内，全部在 develop 上复算）：`git -C /data/home/yale/work/quay log develop --format='%H%x09%ct%x09%s'`，按 `ct` 过滤窗口，subject 命中 `^tasks: (\S+) 记录未落地原因（worker exited-not-landed）$` ⇒ 注记提交；对每个 sha 跑 `git show <sha>:tasks/<id>.md` 取 `status:` ⇒ 写 ready 数；subject 含 `reset` ∧ `fan-in 收敛` ⇒ reset 提交；`.quay/task-status-events.jsonl` 按 `at` 过滤窗口 + `from=='done' and to!='done'` ⇒ 事件与 `actor.id` 分布。输出：①注记提交 **61**（立案读数 62，差 1 —— 同窗口另有 3 条 subject 为 `tasks: 簿记合批 N 个任务，…记录未落地原因…` 的合批提交，它们是另一条 grep 口径，逐条已核；本任务未改口径，如实报 61）；②其中写 `status: ready` **61**（61/61，立案 61/62）；③reset 提交 **30**；④`done→non-done` 事件 **32**，actor 分布 `worker-fan-in flipTaskDone reset`=30、`cli:3855530`=1、`cli:1136262`=1（末者即第五节 `GRANDCHILD-REVERTED`）。三处 `file:line`（fork point `a78d6d6e6`，即修复前）：读主检出 `plugin/scripts/worker-driver.ts:2604`（`raw = fs.readFileSync(path.join(root, rel), "utf8")`）；整文件回写 `:2628` 与 `:2638`（`${split.open}${split.frontmatterRaw}${split.close}${body}`）；提交+传播 `:2617`（`commitTaskFile(root, rel, message)`）与 `:2618`（`syncDocDevelopBidirectional(root)`）。
- [x] AC2（修 + 正负两臂，负臂真的红过）：`projectBlockerToTaskRecord` 写盘前经新增的 `readTaskStatusAtMergeTarget`（`plugin/scripts/driver-filters.ts`，与 `markNeedsHuman` 共用的唯一读数）读 **merge target**（`develop` 或 `resolveTaskMergeTarget` 解析出的 goal 分支）上的 `status:`，写回的就是那个值（`${split.open}${patchedFm.fm}${split.close}${body}`）；读不到（ref 不可解析 / 文件在但无 `status:` 行 / 本地无 status 行且 merge target 上也无文件）⇒ **fail-closed 不写盘**，`refusal` 具名。正臂（`plugin/test/driver-filters-retry-cap.test.mjs`「the note does NOT replay a stale status — merge target wins」）：主检出 `ready` ∧ develop `done` ⇒ 写盘后文件 `status: done`、`## Blocker` 照常出现、`statusPreserved:true`、`statusSource:"merge-target"`、`mergeTargetStatus:"done"`；该文件 12/12 绿。fail-closed 臂（「merge-target status unreadable」）：无 develop ref 的仓库 ⇒ `ok:false`、`statusPreserved:false`、`refusal:"merge-target-status-unreadable: merge-target-ref-unresolvable(develop)"`、任务文件逐字未变（⛔ 不静默沿用旧值、⛔ 不写回 null）。负臂（真跑）：把那一行写回改回 `${split.frontmatterRaw}` ⇒ `not ok 9 - projectBlockerToTaskRecord: the note does NOT replay a stale status — merge target wins`，`error: 'the landed flip SURVIVES the note (⛔ ready replayed from the stale checkout)'`，actual 全文含 `status: ready`，`# tests 12 / # pass 11 / # fail 1`；`git checkout -- plugin/scripts/worker-driver.ts` 还原 ⇒ `# pass 12 / # fail 0`。⚠️ 与 AC2 措辞的一处偏离，如实记录：本实现把「merge target 与主检出**不一致**」处理成**采用 merge target 的值并具名 `statusSource:"merge-target"`**（⛔ 不静默沿用旧值），而不是整条拒绝写盘 —— 因为 AC5 要求落地后每轮 `statusPreserved:true`，整条拒绝会让注记通道在正是要修的那一格消失（正臂同时断言 `## Blocker` 照常出现）；「读不到」那一支仍严格 fail-closed。
- [x] AC3（同类写入面清点，硬规则 5b）：按位置扫描 `plugin/scripts/*.ts`（同一函数体内同时出现「从 `root` 读整份任务文件」+「`fs.writeFileSync` 回写同一路径」+「`commitTaskFile*` / `syncDocDevelopBidirectional`」，注释与字符串不算）命中 **3** 处，前 3 条实际内容：`[1] plugin/scripts/driver-filters.ts:2164 markNeedsHuman`（read `const raw = fs.readFileSync(file, "utf8");` / write `fs.writeFileSync(file, written);` / commit `const committed = commitTaskFile(root, rel, message);`）；`[2] plugin/scripts/worker-driver.ts:2624 projectBlockerToTaskRecord`（read `raw = fs.readFileSync(path.join(root, rel), "utf8");` / write `fs.writeFileSync(path.join(root, rel), ...)` / commit `const committed = commitTaskFile(root, rel, message);`）；`[3] plugin/scripts/worker-fan-in.ts:3392 syncDoneToDocFace`（read `text = fs.readFileSync(file, "utf8");` / write `fs.writeFileSync(file, nextText, "utf8");` / commit ``commitTaskFile(root, rel, `tasks: 翻 ${task} done（goal 分支落地，状态双写 develop）`)``）。判定：①**能**把 landed 任务打回非 done（`from` 闸读主检出旧 `ready` ⇒ 把已 landed 的 done 写成 needs-human）—— **本轮已修**（`from` 改为 merge target 的值，读到非 todo/ready ⇒ 拒写并具名 `merge-target-status-<值>`）；②**能**（本任务的缺陷）—— **本轮已修**；③**不能**（唯一状态改动方向是 ready→done，且只在 `mergeTarget !== "develop"` 的 goal 分支落地路径上跑，陈旧只会「更前进」）。另按 5b 把不匹配上述字面模式、但同属「写 status」的其它面逐个判并贴结论：`flipTaskDone`（worktree 内，reset 以 mergeTarget 非 done 为结构性前提）、`setTaskStatus`（todo 闸已读 develop ref）、`applyStatusAlignments`（只在 doc 侧更前进时回写）、簿记 flush（`queueBookkeepingCommit` 的生产唯一生产者就是 ②）—— 四处均**不能**打回 landed。⛔ 未只修被点名的那一处。AC3 负臂（真跑）：把 `markNeedsHuman` 的 `from` 改回 `statusFromFrontmatter(split.frontmatterRaw)` ⇒ `not ok 11 - markNeedsHuman: merge target says done ⇒ refuse — a landed task is never turned needs-human (AC3)`，`error: 'refused / true !== false'`，`# pass 11 / # fail 1`；`git checkout` 还原 ⇒ `# pass 12 / # fail 0`。
- [x] AC4（护栏语义不被本任务顺手放宽）：`git -C <worktree> diff develop -- plugin/scripts/throughput-ab.ts | wc -l` ⇒ **0**（零 hunk，本任务未触碰该文件）；`goals/AC-973-…-p.md` 的 `criterion` 经 `parseFrontmatterCompletely` 取出后 **3259 bytes**、sha256 **`2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259`**，与立案值逐字相同；`.quay/task-status-events.jsonl` 未删改（窗口内 `done→non-done` 仍 32 条、actor 分布不变），30 条历史 reset 事件一条未动。
- [ ] AC5（生产载体上「不再发生」的直接量，可假）：读数载体已就位——`.quay/worker-outcome.jsonl` 每轮记录新增 `blocker_note` 字段（`{ok, changed, committed, queued, statusPreserved, statusSource, mergeTarget, mergeTargetStatus, refusal}`），落地后对**新产生的**每一轮要求 `blocker_note.statusPreserved === true` 且 `mergeTarget` 上该任务的 `status:` 与写入后一致；同时 develop 上不得再出现「`记录未落地原因` 提交把某任务 `status:` 从 done 写成 ready」（判据：该提交的 `git show <sha>:tasks/<id>.md` 的 `status:` ≠ `ready`，或与 merge target 逐字相同）。落地后窗口计数与故障前 62/61 的对比待运行读数。（待外部）

## DoD

- [x] AC1–AC4 都跑过并贴读数；AC2 / AC3 的负臂真的红过（把实现改回去 ⇒ 红），不是文字声明 —— 两条负臂的 `not ok` 与 `# fail 1` 已逐字贴进 AC2/AC3，还原后 `# pass 12 / # fail 0`。
- [ ] AC5 的生产读数逐字记录；若落地后新窗口仍无一轮经过 blocker 投影，如实写「本窗口无样本」，⛔ 不算通过（硬规则 3b：缺值 ≠ 0）。（待外部）
- [x] 结论是「已有机制在管、只是失败」⇒ 修那个机制，⛔ 不新建并行机制：落点仍是 `projectBlockerToTaskRecord` 与它已用的 `commitTaskFile` / `syncDocDevelopBidirectional`（以及同族的 `markNeedsHuman`），新增的只有一个**读数函数** `readTaskStatusAtMergeTarget`（状态来源，不是第二个状态写入口）；未新造第二个注记载体、未新增 AC。
- [x] 第四节残留数字按落地时载体重算并逐字交回：`.quay/throughput-ab.json` 落地时**未重生成**（生产者跑的是主检出，本 worker 不得写主检出），故按**同一载体逐字重读**交回——`generatedAt 2026-12-15T07:39:02.464Z`、`guardrails.evaluated:true`、`satisfied:false`、`verdicts` = firstLandingRate `fail` / workerRoundsPerTaskP50 `pass` / workerRoundsPerTaskP95 `fail` / regressionPerLandedTask `fail` / humanInterventionPerLandedTask `fail`，数值与 finding 表格逐字相同（0.704348→0.5；P50 1→1、P95 3→4；0.086207→0.189189（10/116→14/74）；0.060345→0.121622（7/116→9/74））。**哪条是「落地前残留」**：四条全部是（窗口内已记录的 14 个 landed 任务与 37 个多轮任务不会被重算消失）。**哪条仍在新产生**：截至本读数，窗口结束（`2026-12-15T07:38:26.020Z`）之后 `.quay/task-status-events.jsonl` 新增 `done→non-done` 事件 **0** 条、develop 上新增 `记录未落地原因` 提交 **0** 条 —— 缺值 ≠ 0（也可能只是该时段无轮次），判据仍是 AC5 的落地后读数。⛔ 未改窗口起点 / 阈值 / 回归口径 / criterion。

该轴仍暗,理由:本 diff 只改 driver 层两条写入面的状态来源（plugin/scripts/worker-driver.ts、plugin/scripts/driver-filters.ts）与两个测试文件，未新增/移动任何 packages/ 模块、未新增跨层 import，L_D（依赖结构/环）与 L_G（god-package）的读数不会因本 diff 改变；archguard 的 L_D/L_G 读数器本轮未运行。

## Touches
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters-retry-cap.test.mjs`
- `plugin/test/bookkeeping-queue-strand-recovery.test.mjs`
- `tasks/gap-goal918-blockernote-replays-stale-status-unlands-landed-task.md`
