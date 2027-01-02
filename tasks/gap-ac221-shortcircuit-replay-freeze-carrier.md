---
id: gap-ac221-shortcircuit-replay-freeze-carrier
title: AC-221 判据的 4 条 aged 短路事件永久判不出——回放源是 90 天滚动 reflog、且生产短路决策不留 develop
  侧读数；改为事件时刻自证 + 冻结载体，legacy 账封闭为 4 条且只许缩小
status: needs-human
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: plan
goal_ac: AC-221
---
**type:** plan

## Proposal

**本轮直接量**（2027-01-02，主检出 `/data/home/yale/work/quay`，逐字跑 AC-221 记录里的 criterion）：

```
$ QUAY_GOAL_CRITERION_LIVE=1 node --no-warnings --experimental-strip-types \
    --test plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs
ℹ tests 12   ℹ pass 10   ℹ fail 2            (exit 1)
✖ AC4（源过期不再变红）：每条 aged 事件 developTipAt()===null 且 source='dag' 且 classified=true
    actual 'unclassified' / expected 'dag'   (gap-goal-driver-blind-to-driven-system-health@2026-09-12T14:47:05.372Z)
✖ 落地(bdbdb368d / 2026-09-09T11:28:11Z)后自动消歧为真复发的 "AC 未全勾" 短路事件数为 0
    `4 !== 0`
```

判据自报的分母读数（同一次运行）：

```
[主判据分母] 落地后短路事件总数=214；reflog 臂分类=151；dag 臂分类=58；时代错置(不可断言)=1；unclassified=4；真复发=0
```

**⇒ 两条红色是同一个根因，不是两个缺陷。** 214 条落地后短路事件里有 4 条既判不出「复发」也判不出「非复发」；AC4 那条断言（「aged 事件必须由 dag 臂判出」）正是这 4 条的直接投影。要防的事（2026-09-07 那类假阴性复发）在**可判定**的 210 条上确实是 0——红的不是复发，是**仪器读不出**。

**4 条事件的逐条读数**（reflog 臂 / dag 臂各自的原话）：

1. `gap-goal-driver-blind-to-driven-system-health@2026-09-12T14:47:05.372Z`
   reflog 臂：develop 在该时刻前无可读提交；dag 臂：最先全勾版本 2026-09-12T14:22:01 **不晚于**事件 ⇒ 下界臂判不出
2. `gap-release-softprops-missing-explicit-tag-name@2026-09-16T12:14:51.592Z`
   dag 臂：最先全勾版本 2026-09-16T09:04:19（早 3h11m）⇒ 判不出
3. `gap-goal-batch-dry-run-noop@2026-09-18T11:12:40.533Z`
   dag 臂：最先全勾版本 2026-09-18T11:11:34（早 66s）⇒ 判不出 —— **这条正是 `gap-ac221-replay-anachronistic-develop-ref` 里那条 16.5 秒传播竞态的样本**（当时实测 develop 当刻 tip=`b3d0ea5f3`(11:00:28)，全勾版本 `ca1a8276d` 直到 11:12:57 才进 develop）
4. `gap-goal-branch-ac-phase-field-and-split-evaluation@2026-10-03T11:08:30.300Z`
   dag 臂：最先全勾版本 2026-10-03T11:08:11（早 19s）⇒ 判不出

**根因（结构性，三条同时成立）**：

1. **回放源是 90 天滚动缓存。** `git reflog show develop` 当前最早条目 = `de4de62ce4 develop@{2026-10-03 20:14:02 +0800}` = **2026-10-03T12:14:02Z**，窗口边界就压在第 4 条事件（11:08:30Z）之后 66 分钟；4 条事件全在窗口外 ⇒ 只能落到 dag 臂。**这不是一次性的坏运气**：本轮实测窗口外（>90 天）的落地后事件已有 **66 条**（dag 臂兜住 62 条，4 条落在盲区），**未来 30 天内还会有 36 条滚出窗口**。⇒ 只要回放源是缓存，`unclassified` 就只能**单调增长**，这条判据在长周期上**不可能保持绿**。
2. **生产短路决策不留 develop 侧读数。** `acShortCircuitVerdict()`（`plugin/scripts/worker-driver.ts:6319`）确实读了 `git show develop:tasks/<id>.md` 并算了 `devV = flipAcGateVerdict(developBody)`——union 判定（AC-218）就建立在它上面；但它只返回 `{shortCircuit, reason}`，outcome 记录（`worker-driver.ts:6071`）只写 `short_circuit: "ac-not-checked"`。**既不写 develop ref sha，也不写 develop 侧 blob sha，更不写 `devV` 的判定** ⇒ 「事件当刻 develop 是否已全勾」这个量**在它产生的那一刻就没有落盘**（硬规则 4c：量必须穿过所有中间层还取得到）。90 天一到，剩下的只有提交日期层面的考古。
3. **dag 下界臂结构性只覆盖单侧。** 它能证的只有「事件时刻**不可能**已全勾」（`minCt > T`）；`minCt ≤ T` 时两个方向都证不了。4 条事件全部落在这一侧——这不是臂写错了，而是**臂的能力边界**，而 AC4 把「aged ⇒ dag 能判出」当成了普遍成立。

**已实测排除的一条看似可行的修法（负结果，避免执行者重走）**：把 develop 的 **first-parent 链**（develop 自己当过的 tip 序列，不随 reflog 过期）当回放源。本轮实跑 4 条事件（`.quay/ac221-fp-probe/probe.mjs`）：2 条判非复发（事件 1 在 `c895b9423`(14:44:20) 处 3/4 `ok=false`；事件 3 在 `59149c772`(11:05:25) 处 0/6 `ok=false`），2 条判**复发**（事件 2 在 `d5c654dcb`(12:09:57) 处 3/3 `ok=true`；事件 4 在 `571c56662`(11:08:11) 处 6/6 `ok=true`）。**⛔ 这条臂两个方向都不成立**：它在链序上取「`ct ≤ T` 的最新一条」，而真实 tip R 满足 `arrival(R) ≤ T` 且 `ct(R) ≤ T` ⇒ 取到的 C 在链序上 **≥ R**（过近似）；ff 采纳的提交其 `ct` 早于它进入 develop 的时刻（事件 4 的候选距事件仅 19 秒，事件 2 的候选是 `tasks: … task_write by cli:` 传播提交、距事件 4.9 分钟）——这正是本 AC 已被烧过两次的那类传播竞态（`--until` 时代错置 16.5 秒、同秒错位）。取到 2 条「复发」恰恰证明它会**凭空造出复发**。

<!-- dedup-ref -->
与已 done 的 `gap-ac221-replay-anachronistic-develop-ref` / `gap-ac221-replay-same-second-post-decision-push` / `gap-ac221-replay-reflog-retention-expiry` 同属 AC-221 的回放臂家族，但不是同一处修法重复：前三轮都在**换回放源**（reflog 精确 → dag 下界），本轮要终止的是「回放源是缓存」这个前提本身。另 `gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3`（ready）也 Touches `worker-driver.ts`，但机制无关（worker loop 空转 / exit 3），**保持独立**：接受面独立，且该任务已 ready 即将派发。

**为什么前一轮修复没兜住**：`gap-ac221-replay-reflog-retention-expiry` 的前提是「dag 下界臂能让 aged 事件不再变红」，它的 AC4 直接写成「30 条 aged 全部由 dag 臂分类」。那条读数当时为真（30/30 恰好全落在 `minCt > T` 一侧），但**样本恰好全在臂的一侧**；事件随时间滚出窗口后，落进 `minCt ≤ T` 一侧的样本出现了，AC4 的断言就不再成立。**这是判据形状的教训**：一个只覆盖单侧的臂，其覆盖率必须**逐事件实测**，不能由「上次 30 条全过」外推。

**修法方向（要求，不是实现细节）——五条腿，缺一条这个 AC 就只能再红一次**：

- **甲（事件时刻自证，正向、永不过期）**：短路决策发生时就把 develop 侧读数写进 outcome 记录——至少 `develop_ref_sha`、`develop_task_blob_sha`（`git rev-parse develop:tasks/<id>.md`）、`develop_verdict {status, checked, total, ok}`；读不到时写 `null` **且与「读到空文件」分开**（硬规则 6/3b：缺值 ≠ 某取值 ⇒ `develop_body_absent` 与 `develop_verdict:null` 必须是两件事）。此后新事件**不需要任何回放**。
- **乙（自证臂 + 缺字段即红）**：判据新增「自证臂」，优先于 reflog/dag 两臂：记录带 `develop_verdict.ok=true` ⇒ **复发**；`ok=false` ⇒ 非复发；带字段但读不懂/不全 ⇒ `unclassified`（fail-closed，⛔ 不许回落到 reflog 猜）。**并且**：甲落地之后发生的短路事件若**缺**这些字段 ⇒ 必须 `unclassified`（正控制：把「载体悄悄不再写」变成红色，而不是让判据变绿）。
- **丙（冻结载体：把还读得出来的读数在过期前钉死）**：新增**只追加、写一次**的冻结载体（`plugin/test/fixtures/ac221-frozen-readings.json`），每条 = `(task, ts, source, readAt, develop sha, status, checked, total, ok)`。臂顺序改为 **自证臂 → 冻结读数 → reflog 臂（判出即写回冻结载体）→ dag 臂**。本轮一次性回填窗口内 151 条 reflog 读数 + 58 条 dag 读数。⇒ 此后**任何事件在过期前没有被冻结，就会在过期后变红**——方向正确（宁可红，不可静默丢证据），并把「未来 36 条滚出窗口」从必然变红变成已预先固化。
- **丁（legacy 账：只允许 4 条、只允许早期、只允许缩小）**：4 条在冻结载体诞生**之前**就已过期的 residue 单列一个**封闭**载体（`plugin/test/fixtures/ac221-legacy-undecidable.json`），每条必须带 (i) 逐源穷尽读数（reflog 臂为何 null 的具体理由 + dag 臂 `minCt` 读数 + first-parent 臂为何不采信的读数），(ii) 「该事件早于冻结载体落地时刻」这条断言。判据必须同时断言：**条目数 == 4 且不增长**（多一条即红）、**任何 ts ≥ 载体落地时刻的条目出现即红**、**任何一条在运行时已可判定 ⇒ 必须移出载体**（缩小方向允许、增长方向禁止）。⛔ 禁止把 `unclassified` 改成不计数、或把 fail-closed 改成「非复发」——那是人 2026-09-09 已经否掉的 confound。
- **戊（AC4 形状）**：把「每条 aged 事件必须由 dag 臂 `classified=true`」改成「每条 aged 事件必须被**某个可靠臂**判出，或列在丁的封闭 legacy 账里」，并保留「账不增长」这条可执行对照。dag 臂的单侧边界要写进测试注释，⛔ 不要再让下一个读者以为它是全覆盖。

## Plan

1. 先落**甲**：`acShortCircuitVerdict()` 返回 develop 侧三元读数；`worker-driver.ts:6071` 的 outcome 记录写入 `develop_ref_sha` / `develop_task_blob_sha` / `develop_verdict` / `develop_body_absent`。三态单测（develop 全勾 / 未全勾 / `git show` 失败读不到），断言「读不到」写 `null` 而非 `false`。
2. 落**乙**：判据加自证臂 + 「甲落地后缺字段即红」的正控制（用冻结的 outcome fixture，不依赖生产再发一次短路）。
3. 落**丙**：写冻结载体格式 + 一次性回填（回填在一次性脚本/测试内完成并提交载体，⛔ 不新增常驻 scheduled 脚本）；改造臂顺序；加负控制「事件已过期且无冻结读数 ⇒ 红」（删一条冻结读数即红）。
4. 落**丁**：4 条 legacy 条目 + 三条断言（==4、不增长、只在早期、可判定即须移除）。
5. 落**戊**：改 AC4 的断言形状；把 dag 臂单侧边界与 first-parent 臂的负结果写进文件头注释（`时代错置` 那节旁边）。
6. 自跑：`QUAY_GOAL_CRITERION_LIVE=1 … --test …` exit 0，且打印 `真复发=0；unclassified=0；legacy(过期前未冻结)=4（冻结不增长）`。

## Acceptance Criteria

- [ ] `AC1（自证载体真写）`：`plugin/test/ac-shortcircuit-develop-reading.test.mjs` 三态单测通过，且断言 `acShortCircuitVerdict()` 返回值带 `develop_ref_sha`/`develop_task_blob_sha`/`develop_verdict` 三项；「`git show develop:…` 失败」用例断言三项**存在且为 null**，与「读到空 body」用例取值**可区分**（`node --test plugin/test/ac-shortcircuit-develop-reading.test.mjs` exit 0）
- [ ] `AC2（记录落盘）`：`grep -n "develop_task_blob_sha" plugin/scripts/worker-driver.ts` 命中的是 outcome **记录构造处**（不是类型声明/注释，硬规则 2 按位置判定），且一条冻结 outcome fixture 经该构造路径后**含**该字段
- [ ] `AC3（自证臂三态）`：判据对三条冻结 fixture（`ok=true` / `ok=false` / 字段缺失）分别判 `复发` / `非复发` / `unclassified`；缺失那条是**正控制**——把臂改成「缺字段就当非复发」，该条必须变红
- [ ] `AC4（甲落地后缺字段即红）`：构造一条 ts 晚于甲落地时刻、且不带 develop 侧字段的 outcome fixture ⇒ 判据报红（载体停写不会被静默吞掉）
- [ ] `AC5（冻结载体生效且不回退）`：删掉冻结载体任意一条后重跑判据 ⇒ **红**（该事件已过期、无冻结读数）；恢复后 ⇒ 绿
- [ ] `AC6（legacy 账封闭）`：`plugin/test/fixtures/ac221-legacy-undecidable.json` 条目数 `== 4`；4 条逐条带 reflog 臂 null 理由 + dag 臂 `minCt` 读数 + first-parent 不采信读数；并断言「插入第 5 条 ⇒ 红」「插入一条 ts ≥ 载体落地时刻的条目 ⇒ 红」
- [ ] `AC7（AC4 形状改造）`：`AC4（源过期不再变红）` 不再要求 aged 事件一律 `source==='dag'`，改为「由自证臂/冻结读数/dag 臂之一判出，或列在 legacy 账」；文件头写明 dag 臂只覆盖单侧、first-parent 臂两方向皆不可用（含本轮 2 条假复发的逐条读数）
- [ ] `AC8（主判据真绿）`：`QUAY_GOAL_CRITERION_LIVE=1 node --no-warnings --experimental-strip-types --test plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs` exit 0，输出含 `真复发=0` 与 `unclassified=0`，legacy 计数 == 4
- [ ] `AC9（负控制：0 不是恒真）`：把冻结载体里某条已知**非复发**读数改成 `ok=true` 后重跑 ⇒ 判据必须报 `真复发=1` 变红（证明这条 0 能被取假，硬规则 4）
- [ ] `AC10（默认路径不变）`：未设 `QUAY_GOAL_CRITERION_LIVE=1` 时 live 段仍 SKIP、不读生产载体，`node --test` 在无该环境变量下 exit 0
- [ ] `AC11（Touches 纪律）`：`git diff --stat` 只含 Touches 列出的文件

## Definition of Done

- [ ] 五条腿（甲乙丙丁戊）全部落地并合入 develop，判据在主检出的**生产载体**（真实 `.quay/worker-outcome.jsonl` + 真实 `develop` ref）上跑绿——不是只在 fixture 上绿
- [ ] 冻结载体已**真实回填**：条目数 ≥ 209（151 reflog + 58 dag），每条带 develop sha 与判定读数；legacy 账恰 4 条且带逐源穷尽证据
- [ ] 生产侧可见：一条**新**的短路事件（或按甲路径构造的记录）在 `.quay/worker-outcome.jsonl` 中带 `develop_task_blob_sha` 与 `develop_verdict`（DIR-026 Reading A：真对象经过真机制，不是 fixture 证明「能产出」）
- [ ] first-parent 臂的负结果（2 条假复发的逐条读数）与 dag 臂单侧边界写进测试文件头，下一个读者不会重走
- [ ] `node plugin/scripts/task-schema-check.ts tasks/gap-ac221-shortcircuit-replay-freeze-carrier.md` exit 0

## Touches

- `plugin/scripts/worker-driver.ts`（甲：`acShortCircuitVerdict()` 返回值 + outcome 记录字段）
- `plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs`（乙丙丁戊 + 臂顺序 + 文件头）
- `plugin/test/ac-shortcircuit-develop-reading.test.mjs`（新，AC1 三态单测）
- `plugin/test/fixtures/ac221-frozen-readings.json`（新，丙）
- `plugin/test/fixtures/ac221-legacy-undecidable.json`（新，丁）
- `tasks/gap-ac221-shortcircuit-replay-freeze-carrier.md`（自 touch）

## Needs-Human

**执行 2027-01-02T04:09:36.179Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[`AC4（甲落地后缺字段即红）`：构造一条 ts 晚于甲落地时刻、且不带 develop 侧字段的 outcome fixture ⇒ 判据报红（载体停写不会被静默吞掉） | 五条腿（甲乙丙丁戊）全部落地并合入 develop，判据在主检出的**生产载体**（真实 `.quay/worker-outcome.jsonl` + 真实 `develop` ref）上跑绿——不是只在 fixture 上绿]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
