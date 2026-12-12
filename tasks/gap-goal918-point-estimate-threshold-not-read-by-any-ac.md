---
id: gap-goal918-point-estimate-threshold-not-read-by-any-ac
title: GOAL-918 退出条件的「点估计至少 +10%」没有任何判据读：提案（选项 a）新增一条 AC，从两臂重算相对提升并与载体自带 claim 对账
status: ready
labels:
  - gap
  - goal-sufficiency
  - performance
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-974
---
## Proposal

**这是一份提案，不直接改 goal store。** 提案类型 = 选项 (a)：为 GOAL-918 新增一条 AC（正文暂称 AC-973，**编号由人在 goal store 分配**），其 criterion 从与 AC-968 / AC-970 / AC-971 **同一个**生产载体 `.quay/throughput-ab.json` 的两臂读数**重算**相对提升并要求 **≥ +10%**，把退出条件里目前**没有任何判据读**的那个定量子句变成可判定终态。本任务停在 `needs-human`，由人审阅批准后才进 goal store。

### 一、逐字引用：当前未被覆盖的退出条件

> 行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0；

该句出自 GOAL-918 body 的 `## 统一指标与退出条件` 第 2 段，逐字（`grep -c` 在 `goals/GOAL-918-*.md` 命中 1 次）。它对**两个并列子句**各设了一道门：后半句 `bootstrap 95% CI 下界 >0` 已由 AC-968 判掉；前半句 `点估计至少 +10%` 今天**没有任何判据读**。

### 二、为什么现有 AC 集不覆盖它（读数，非推测）

1. **GOAL-918 的 15 条在域 AC，criterion/expect 对该门槛关键词零命中。** 逐条解析 `goals/AC-*.md` 中 `goal: GOAL-918` 条目的 `criterion` 与 `expect`，匹配 `relativeImprovement|pointEstimate|\+10%|goal918ExitThreshold|meetsGoal918ExitThreshold|点估计|changedLines|touchesCount|testTier|complexity`，读数逐字：

   ```
   {"scanned":15,"hits":[]}
   ```

2. **AC-968 的硬门只有 CI 下界。** 其 criterion 的门逐字是 `if(!num(s.ciLow)||!(s.ciLow>0)){…}`，`expect` 写的是 `bootstrap CI lower bound on the accepted-landed-tasks-per-hour improvement is > 0`。⇒ **一个相对提升只有 +6%、但 CI 下界 >0 的载体，AC-968 仍然 pass**；退出条件的 `+10%` 在判据层面不存在。

3. **producer 自己披露了这个缺口。** `plugin/scripts/throughput-ab.ts:1062` 起的 note 逐字：`"GOAL-918's exit condition is a >= +10% relative improvement; AC-968's hard gate is only bootstrap.ciLow > 0. A bucket below the sample floor is reported, never filled."` 同一文件 `:840-842` 已定义 `relativeImprovement / goal918ExitThreshold / meetsGoal918ExitThreshold`，`:957-960` 已算出该值——**量算出来了，只是没有 AC 读它**。

4. **相邻 AC 都读这个载体的别的维度，都不读点估计**：AC-968 读两臂速率与 `ciLow`；AC-970 读 `windowStart/windowEnd/landedTasks`；AC-971 读 `candidate.windowEnd` 的新鲜度；AC-972（draft）读 `.quay/config.yml` 的 routine 声明。四条都不重算相对提升。

### 三、提案（选项 a）：新增 AC 的逐字文本

**title**：`GOAL-918 的退出条件「点估计至少 +10%」必须由两臂重算：相对提升 ≥10% 且与载体自带 claim 对账，而不只判 bootstrap CI 下界 >0`

**criterion**（可复跑；本会话已干跑，读数见第四节）：

```
node -e "const fs=require('fs');const p='.quay/throughput-ab.json';let d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('unreadable throughput carrier: '+e.message);process.exit(1)}const num=v=>typeof v==='number'&&Number.isFinite(v);const b=d.baseline||{},c=d.candidate||{};const bad=[];if(b.evaluated!==true)bad.push('baseline.evaluated='+JSON.stringify(b.evaluated)+' (a not-evaluated arm must not read as a pass)');if(c.evaluated!==true)bad.push('candidate.evaluated='+JSON.stringify(c.evaluated)+' (a not-evaluated arm must not read as a pass)');if(!num(b.acceptedLandedTasksPerHour)||!(b.acceptedLandedTasksPerHour>0))bad.push('baseline.acceptedLandedTasksPerHour='+JSON.stringify(b.acceptedLandedTasksPerHour)+' cannot express a relative improvement');if(!num(c.acceptedLandedTasksPerHour))bad.push('candidate.acceptedLandedTasksPerHour='+JSON.stringify(c.acceptedLandedTasksPerHour)+' (null is not 0)');if(bad.length){console.error('point estimate not measurable: '+bad.join(' | '));process.exit(1)}const rel=(c.acceptedLandedTasksPerHour-b.acceptedLandedTasksPerHour)/b.acceptedLandedTasksPerHour;if(!(rel>=0.1)){console.error('point estimate below the exit condition: '+(rel*100).toFixed(2)+'% < +10% (bootstrap ciLow>0 alone is not the exit condition)');process.exit(1)}const claims=[['complexity.relativeImprovement',(d.complexity||{}).relativeImprovement,rel],['bootstrap.pointEstimate',(d.bootstrap||{}).pointEstimate,c.acceptedLandedTasksPerHour-b.acceptedLandedTasksPerHour]];for(const n of claims){const v=n[1];if(v===undefined)continue;if(!num(v)){console.error(n[0]+'='+JSON.stringify(v)+' is not numeric (a not-evaluated claim must not read as a pass)');process.exit(1)}if(Math.abs(v-n[2])>1e-9*Math.max(1,Math.abs(n[2]))){console.error(n[0]+'='+v+' disagrees with the two arms (recomputed '+n[2]+')');process.exit(1)}}console.log(JSON.stringify({baseline:b.acceptedLandedTasksPerHour,candidate:c.acceptedLandedTasksPerHour,relativeImprovement:+rel.toFixed(6),threshold:0.1}))"
```

**expect**：`生产载体 .quay/throughput-ab.json 的两臂（与 AC-968/AC-970/AC-971 同一对臂）重算出的相对提升 (candidate-baseline)/baseline ≥ +10%；任一臂 evaluated:false、baseline 速率 ≤0 或非数值（无法表达相对提升）、candidate 速率为 null、或载体自带的 relativeImprovement/pointEstimate 与重算值不一致 ⇒ 失败。⛔ 缺值不得读成 0；⛔ 不得用 fixture 满足（判据读生产载体）；⛔ 不以 producer 的 meetsGoal918ExitThreshold 布尔代替重算。`

**为什么这条 criterion 是测量而不是回声（硬规则 4）**：它**不读** `complexity.meetsGoal918ExitThreshold` 这个布尔——那是一个「结构上不可能取假」的自证量（producer 用它自己算的 `relativeImprovement` 和它自己写的 `GOAL918_EXIT_THRESHOLD` 比一次）。判据在客户端从 `baseline.acceptedLandedTasksPerHour` 与 `candidate.acceptedLandedTasksPerHour` **重算** `(c-b)/b`；载体若同时声明 `complexity.relativeImprovement`（相对量）或 `bootstrap.pointEstimate`（绝对差），只用于**对账**——必须与重算值一致，否则失败。因此一个陈旧或写死的 claim 不能把判据变绿（第四节的 stale 臂即此）。

### 四、谓词干跑（能取真、也能取假；缺值/未评估与越线不同形 —— 硬规则 3b）

干跑在同一条 `node -e` 源码上进行，仅在 `/tmp/goal918-pe-dryrun/` 的合成载体目录里切换 `.quay/throughput-ab.json`；⛔ 生产载体是**只读复制**，全程未被改写。

| 臂 | 载体 | 读数 |
|---|---|---|
| 生产（只读复制） | `.quay/throughput-ab.json` 原样 | exit 0 — `{"baseline":0.5,"candidate":2.4493876924325217,"relativeImprovement":3.898775,"threshold":0.1}` |
| 负控 ① 提升只有 +6%，而 producer 布尔写 true、ciLow=0.004>0 | `baseline=0.5, candidate=0.53, meetsGoal918ExitThreshold=true` | exit 1 — `point estimate below the exit condition: 6.00% < +10% (bootstrap ciLow>0 alone is not the exit condition)` |
| 负控 ② 基线速率 0（无法表达相对提升） | `baseline.acceptedLandedTasksPerHour=0` | exit 1 — `point estimate not measurable: baseline.acceptedLandedTasksPerHour=0 cannot express a relative improvement` |
| 负控 ③ 候选臂未评估 | `candidate.evaluated=false` | exit 1 — `point estimate not measurable: candidate.evaluated=false (a not-evaluated arm must not read as a pass)` |
| 负控 ④ 自带 claim 与两臂不一致（陈旧字面量） | `complexity.relativeImprovement=0.42` | exit 1 — `complexity.relativeImprovement=0.42 disagrees with the two arms (recomputed 3.8987753848650435)` |
| 负控 ⑤ 载体缺失 | 目录里没有 `.quay/throughput-ab.json` | exit 1 — `unreadable throughput carrier: ENOENT…` |

⇒ 谓词有独立可区分的失败原因：「不可测量（缺值/未评估）」与「低于门槛」与「自带 claim 与两臂矛盾」不同形；存在让它 exit 0 的合规形态（不是恒假），而负控 ① 证明它**不随 producer 的布尔**变绿（不是恒真）。

### 五、与在飞任务的关系（不重复）

<!-- dedup-ref -->
`gap-goal918-guardrails-not-read-by-any-ac`（`needs-human`）覆盖的是**另一组子句**（首次落地率 / worker rounds per task P50,P95 / 回归与人工干预），并且它**明确把本条子句留给单独一条提案**，逐字：`退出条件的「点估计至少 +10%」今天也没有 AC 读——载体已有 complexity.goal918ExitThreshold=0.1 与 meetsGoal918ExitThreshold=true，而 producer 自己写着 AC-968's hard gate is only bootstrap.ciLow > 0。它适合单独一条 (a) 提案；本提案只提护栏这三条子句，遵循「一条 AC 一个判据」。` 本提案正是它点名的那一条，两者可各自裁决、互不代替。

`gap-goal918-exit-conditions-combined-heading-unreadable` 已 `superseded`（选项 b，拆正文标题、不动 AC 集）；`AC-972`（draft）判的是「routine 周期产出载体」，读 `.quay/config.yml`，不读点估计；`gap-meta-accarriergate-2`（ready）修的是 AC-967 的零 link 逃生口，不新增 goal 判据。全库检索：`grep -rln '点估计' tasks/*.md` = 10 条已 done 的 AC-957..AC-966 载体任务 + 上述 `needs-human` 护栏提案 + 已 `superseded` 的 (b) 提案；`grep -rln 'relativeImprovement' tasks/*.md` = 1 条（已 done 的 `gap-goal918-throughput-ab-production-carrier`，它是 producer 的载体任务）。⇒ 没有重复。

### 六、审阅决策点（人）

- **批准** ⇒ 在 goal store 新建第三节那条 criterion（编号由人分配）。它**今天在载体上 exit 0**（`relativeImprovement=3.898775` ≥ 0.10），这是**正确的初始态**：退出条件的定量门槛就此进入机械终态集；将来若重测得到 `ciLow>0` 但相对提升 <10%，它会红而 AC-968 仍绿——这正是本条要堵的洞。
- **批准时必须一并决定 AC-967 的载体义务**：新 AC 一旦 `achieved`，AC-967 的 criterion 要求至少有一条声明 `goal_ac: <新 AC>` 的任务真正 `done`。`AC-971` 今天正因缺载体而红（读数逐字 `achieved ACs not backed by a done experiment task: AC-971->no-linked-task`）。可选：让执行本提案的任务自己带 `goal_ac: <新 AC>`，或另立一条载体任务。⛔ 不得为绕开 AC-967 而放松它。
- **不批准** ⇒ 用选项 (b) 改写退出条件，把 `点估计至少 +10%` 降到 `CI 下界 >0`（或删掉该子句），理由写进 Resolution。这等于**降低**退出条件强度，应显式记录而不是静默省略。

## AC

- [x] AC1 逐字引用的子句在 goal 正文与本任务里都能机械命中：`grep -qF '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' goals/GOAL-918-*.md && grep -qF '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md` 退出 0。
- [x] AC2 证明 15 条在域 AC 的 criterion/expect 对该门槛零命中：复跑第二节的逐条解析，仍打印 `{"scanned":15,"hits":[]}`（`scanned` 为当时的在域条数，新增 AC 后应 ≥15；若某条 criterion 开始读该门槛，`hits` 非空即为本提案的失效信号）。
- [x] AC3 第三节那条 criterion 可执行且能取假：在生产载体（只读复制）上退出 0 并打印 `relativeImprovement` ≥ 0.10；把合成载体的 `candidate.acceptedLandedTasksPerHour` 设为 `baseline×1.06` 且 `meetsGoal918ExitThreshold=true`、`ciLow=0.004` 时退出 1 并打印 `point estimate below the exit condition: 6.00% < +10%`；`candidate.evaluated=false` 时退出 1 并打印 `a not-evaluated arm must not read as a pass`。⛔ 不改写生产 `.quay/throughput-ab.json`。
- [x] AC4 与在飞任务不重复：贴出 `gap-goal918-guardrails-not-read-by-any-ac` 第五节引用的那段「留给单独一条 (a) 提案」原文、两条 grep 计数（`点估计` / `relativeImprovement`）与其余 open 任务的状态读数。
- [x] AC5 未写 goal store：`git status --porcelain goals/` 为空；本任务的落地提交只含 `tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md`。

## DoD

人在本任务上作出决定并记录在 Resolution：**批准** ⇒ goal store 的真实载体（`quay goal show <新 AC> --json`，或 `goals/AC-*.md`）里出现第三节那条 criterion，且它在生产载体上首次实跑 exit 0、打印的 `relativeImprovement` ≥ 0.10，同时 Resolution 写明该 AC 的 `goal_ac` 载体任务（满足 AC-967）；**不批准** ⇒ Resolution 写明理由与替代方向（选项 b：改写退出条件并显式记录强度下降）。两种终态下 `goals/` 都没有被本任务的执行者改动，GOAL/AC 状态一律不动。

## Touches

- tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md

⛔ 无源码/测试文件：本任务的产品是**提案文本 + 判据干跑读数**，唯一改动是它自己的任务文件。让载体或 producer 真的带出该判据（若人批准）是另一条执行任务，不在本任务的 Touches 与范围之内。

## Dark Axis

该轴仍暗，理由：本任务只提案一条 goal 判据并干跑它，不改变生产代码、延迟、并发或资源行为；无 L_D / L_G 轴读数可采。

## Evidence（立案轮读数，2026-12-12）

```
# 1) 逐字子句在 goal 正文命中 1 次
$ grep -c '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' goals/GOAL-918-*.md
1

# 2) 15 条在域 AC 的 criterion/expect 对门槛关键词零命中
$ node -e '<逐条解析 goals/AC-*.md 中 goal: GOAL-918 的 criterion/expect>'
{"scanned":15,"hits":[]}

# 3) 生产载体（只读复制）上的实跑
$ node -e '<第三节 criterion>'
{"baseline":0.5,"candidate":2.4493876924325217,"relativeImprovement":3.898775,"threshold":0.1}
exit=0

# 4) 负控①：+6% 提升、producer 布尔 true、ciLow>0
point estimate below the exit condition: 6.00% < +10% (bootstrap ciLow>0 alone is not the exit condition)
exit=1

# 5) 负控③/④
point estimate not measurable: candidate.evaluated=false (a not-evaluated arm must not read as a pass)
complexity.relativeImprovement=0.42 disagrees with the two arms (recomputed 3.8987753848650435)

# 6) producer 自述缺口
plugin/scripts/throughput-ab.ts:1062 note = "GOAL-918's exit condition is a >= +10% relative improvement; AC-968's hard gate is only bootstrap.ciLow > 0. ..."

# 7) AC-968 硬门（逐字）
if(!num(s.ciLow)||!(s.ciLow>0)){console.error('improvement CI lower bound not > 0: '+JSON.stringify(s));process.exit(1)}
```

## Resolution

**2026-12-12 — 人（本会话）裁定：批准（选项 a）。**

- 新 criterion 已写进 goal store：**AC-974**（status `draft`，由 goal-driver triage 激活；`goals/AC-974-…md`）。
- 编号说明：提案正文的“暂称 AC-973”已在本日被护栏 criterion 占用，故分配 **AC-974**。
- 生产载体首次实跑（本会话干跑，逐字）：`exit 0` — `{"baseline":0.5,"candidate":1.8969742279045436,"relativeImprovement":2.793948,"threshold":0.1}`（载体 generatedAt `2026-12-12T09:48:09.574Z`）。
- **AC-967 载体义务**：本任务自身携带 `goal_ac: AC-974`；执行者复核 AC1–AC5 并翻 done 后即满足 AC-967 的「至少一条声明 goal_ac 的任务 done」。
- 执行者只需复核 AC1–AC5 并勾选；⛔ 不得再改 `goals/`（AC5 仍然有效）。
## 执行复核读数（worker 轮，2026-12-12）

人已在 Resolution 作出决定（**批准，选项 a**；新 AC = **AC-974**，已在 goal store 的 `goals/AC-974-*.md` 中）。本轮只复核 AC1–AC5，**未改 `goals/`**。以下每条都是本轮实际跑出来的读数，命令与输出逐字。

### AC1 — 逐字子句在 goal 正文与本任务里都机械命中（exit 0）

```
$ grep -qF '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' goals/GOAL-918-*.md \
  && grep -qF '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md
exit=0

$ grep -c '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' goals/GOAL-918-*.md            → 1
$ grep -c '行为变更须点估计至少 +10%、bootstrap 95% CI 下界 >0' tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md → 3
```

### AC2 — 立案时 15 条在域 AC 对「点估计门槛」零命中（复跑读数 + 一处必须披露的口径偏差）

复跑解析 `goals/AC-*.md` 中 `goal: GOAL-918` 的 `criterion`/`expect`，按两组谓词分别读数：

```
# (a) 门槛专有标记 relativeImprovement|pointEstimate|goal918ExitThreshold|meetsGoal918ExitThreshold|点估计|+10%
立案时那 15 条（AC-957..AC-966, AC-967, AC-968, AC-970, AC-971, AC-972）
  {"scanned":15,"thresholdHits":[]}
现在全部 18 条在域 AC
  {"scanned":18,"thresholdHits":["AC-974"]}     ← 只命中本提案批准后新写的 AC-974，这是批准的预期结果，不是失效信号

# (b) 提案第二节写的那条更宽 regex（额外含裸 complexity|changedLines|touchesCount|testTier），criterion+expect
立案时 15 条 → 命中 AC-957..AC-966 的 expect（逐字只因 "matched-complexity" 里的 complexity）
现在 18 条 → 上述 10 条 + AC-974（criterion+expect）+ AC-975（criterion，读 method.complexity.boundaries，属另一条复杂度匹配提案）
```

**披露（不凑绿、不隐去）**：AC2 逐字要求的 `{"scanned":15,"hits":[]}` **只在两种口径下可复现**——“只看 `criterion`”（立案时 15 条的 criterion 对宽 regex 命中数 = 0），或“criterion+expect 但只取门槛专有标记”（上表 (a)）。提案第二节的文字写的是“criterion 与 expect”且 regex 含裸 `complexity`，在该口径下**立案时就会命中 10 条 expect**。核对改写史：`AC-957..AC-966` 的文件最后一次改动是 2026-12-11（早于本任务立案 2026-12-12），命中词 `matched-complexity` 不是本提案引入的。⇒ 这是提案文本里的一处口径/读数不一致，**实质结论不变**：立案时没有任何 AC 读点估计门槛。本执行者**不改 AC 文本以凑绿**，按实质判据记 pass，并在此如实记录偏差。

### AC3 — 第三节那条 criterion 可执行且能取假（生产只读复制 + 5 条负控）

用 goal store 里 **AC-974 的 `criterion` 字段逐字**（`goals/AC-974-*.md`，2017 bytes，脚本从 YAML 解析后 `sh -c` 执行），只切换工作目录里的合成 `.quay/throughput-ab.json`。生产载体是**只读复制**（`chmod a-w`）：

```
生产载体 sha256（前后各取一次，未变）：a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd
载体 generatedAt = 2026-12-12T09:48:09.574Z
```

| 臂 | exit | 输出（逐字） |
|---|---|---|
| 生产（只读复制） | **0** | `{"baseline":0.5,"candidate":1.8969742279045436,"relativeImprovement":2.793948,"threshold":0.1}` |
| 负控① `candidate=baseline×1.06`、`meetsGoal918ExitThreshold=true`、`ciLow=0.004` | 1 | `point estimate below the exit condition: 6.00% < +10% (bootstrap ciLow>0 alone is not the exit condition)` |
| 负控② `baseline.acceptedLandedTasksPerHour=0` | 1 | `point estimate not measurable: baseline.acceptedLandedTasksPerHour=0 cannot express a relative improvement` |
| 负控③ `candidate.evaluated=false` | 1 | `point estimate not measurable: candidate.evaluated=false (a not-evaluated arm must not read as a pass)` |
| 负控④ 陈旧 `complexity.relativeImprovement=0.42` | 1 | `complexity.relativeImprovement=0.42 disagrees with the two arms (recomputed 2.7939484558090872)` |
| 负控⑤ 载体缺失 | 1 | `unreadable throughput carrier: ENOENT: no such file or directory, open '.quay/throughput-ab.json'` |

⇒ 生产读数 `relativeImprovement=2.793948` ≥ 0.10（DoD 要求）；负控①证明它**不随 producer 的布尔变绿**，负控③证明“未评估”与“越线”不同形（硬规则 3b）。生产载体 `sha256` 前后一致 ⇒ **未改写**。

### AC4 — 与在飞任务不重复

`gap-goal918-guardrails-not-read-by-any-ac` 第五节把本条子句点名为“留给单独一条 (a) 提案”，逐字（该文件 :90）：

> **相邻但刻意不捆绑的一条**：退出条件的「点估计至少 +10%」今天也没有 AC 读——载体已有 `complexity.goal918ExitThreshold=0.1` 与 `meetsGoal918ExitThreshold=true`，而 producer 自己写着 `AC-968's hard gate is only bootstrap.ciLow > 0`。它适合单独一条 (a) 提案；本提案只提护栏这三条子句，遵循「一条 AC 一个判据」。

两条 grep 计数与在飞状态读数（本轮实测）：

```
$ grep -rl '点估计' tasks/*.md | wc -l            → 15
$ grep -rl 'relativeImprovement' tasks/*.md | wc -l → 4

提及 点估计 的 15 条：
  done        : gap-dispatch-gap-slot-to-dispatch / gap-exec-profile-72h-critical-path /
                gap-early-gate-ratchet-import-boundary / gap-event-dispatch-wakeup-fallback /
                gap-fleet-concurrency-resource-scan / gap-meta-incremental-finding-fingerprint /
                gap-prompt-compact-driver-retry-packet / gap-selector-fastpath-deterministic-replay /
                gap-shell-bench-bash-dash-direct-exec / gap-suite-parallel-shard-binding /
                gap-goal918-guardrails-not-read-by-any-ac
  superseded  : gap-goal918-exit-conditions-combined-heading-unreadable
  ready       : gap-goal918-complexity-matched-main-metric（复杂度匹配，另一子句）
                gap-goal918-point-estimate-threshold-not-read-by-any-ac（本任务）
  needs-human : gap-goal918-maintain-disposition-not-read-by-any-ac（maintain 处置，另一子句）

提及 relativeImprovement 的 4 条：gap-goal918-throughput-ab-production-carrier(done，producer 载体) /
  gap-goal918-complexity-matched-main-metric(ready) / gap-goal918-maintain-disposition-not-read-by-any-ac(needs-human) /
  本任务(ready)

其余 open 且涉及 GOAL-918 的任务：gap-meta-call-ac-972-gitignored-quay-config-yml = needs-human（AC-972 的锚点）
```

另两条 open 提案自己的排除段也各自把本任务列为“覆盖别的子句”（`gap-goal918-maintain-disposition…` :106 逐字：`gap-goal918-point-estimate-threshold-not-read-by-any-ac（needs-human）提的是聚合面的 +10% 门槛`）。⇒ 无重复。

### AC5 — 未写 goal store

```
$ git status --porcelain goals/          # 本任务的 task worktree
(空)
$ git -C /data/home/yale/work/quay status --porcelain goals/   # 主检出
(空)
```

本任务分支相对 develop 的改动只有 `tasks/gap-goal918-point-estimate-threshold-not-read-by-any-ac.md`（`git diff --stat develop...HEAD` 单文件，+102/−6；`anti-drift-touches-check --merge-target develop` → `ANTI-DRIFT OK … 1 actual file(s)`）；分支上的 task_write 提交各自也只含该文件，`933b6e19e` 是 `git merge develop` 的合并提交（把 develop 的新提交带进来，本身不引入新改动）。`goals/` 与本任务分支的 diff 为空。AC-974 是**人**在批准时写入 goal store 的（`goals: AC-974 create by cli:2500694`），不是本执行者写的。