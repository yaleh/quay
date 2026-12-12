---
id: gap-goal918-maintain-disposition-not-read-by-any-ac
title: GOAL-918 退出条件的「没有证据支持的实验以 maintain 结束」没有任何判据读：提案（选项 a）新增一条 AC，让生产载体为实验
  AC-957..AC-966 逐个记录一个证据派生的 adopted/maintain 处置
status: ready
labels:
  - gap
  - goal-sufficiency
  - performance
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-976
---
## Proposal

**这是一份提案，不直接改 goal store。** 提案类型 = 选项 (a)：为 GOAL-918 新增一条 AC（编号由人在 goal store 分配），其 criterion 从与 AC-968 / AC-970 / AC-971 / AC-973 **同一个**生产载体 `.quay/throughput-ab.json` 的一个新块 `experiments` 逐个判定每个实验的处置（`adopted` 还是 `maintain`），把退出条件里目前**没有任何判据读**的那半句变成可判定终态。本任务停在 `needs-human`，由人审阅批准后才进 goal store。⛔ 本任务不写 `goals/`，不动任何 GOAL/AC 状态。

### 一、逐字引用：当前未被覆盖的退出条件

> 没有证据支持的实验以 maintain 结束，不通过降低验收换绿。

该句是 GOAL-918 body 的 `## 统一指标与退出条件` 节最后一段的后半句（逐字；`grep -c '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' goals/GOAL-918-*.md` = 1）。

它有两个合取子句，覆盖状态**不同**：

| 子句 | 今天有没有判据读 | 谁读 |
|---|---|---|
| 「没有证据支持的实验以 maintain 结束」（无证据 ⇒ 处置为 maintain） | **没有。0 条** | — |
| 「不通过降低验收换绿」 | 部分（只覆盖「缺值/未评估不得读成 0/通过」这一形态） | AC-968（`ciLow` 必须数值且 >0）、AC-970（`landedTasks` 必须整数）、AC-971（窗口必须可解析）、AC-973（`evaluated!==true`、`null` 与越线分开报） |

⇒ 本提案只提**前半个子句**（处置），遵循「一条 AC 一个判据」；后半句是否要再单独立一条「suite 未被降级」的 AC，列入第六节由人裁定。

### 二、为什么现有 AC 集不覆盖它（读数，非推测）

1. **GOAL-918 的 16 条在域 AC，对处置词表零命中。** 逐条解析 `goals/AC-*.md` 中 `goal: GOAL-918` 条目的 `title` / `criterion` / `expect`（YAML 折叠值已拼回），关键词 `maintain|disposition|adopted|处置|降低验收`，读数逐字：

   ```
   {"acsScanned":16,"statuses":{"achieved":14,"active":2},"titleHits":[],"critHits":[],"expHits":[]}
   ```

   ⇒ **title / criterion / expect 三处都是 0**。这不是「散文里提过就算覆盖」的问题：连提都没提。

2. **生产载体今天没有任何逐实验的处置记录。** `.quay/throughput-ab.json` 的顶层键逐字为 `schema,version,generatedAt,readAt,evaluated,reason,detail,reasons,goal,goalAc,producer,producerCommand,root,method,inputs,baseline,candidate,changeAnchor,bootstrap,complexity` —— **没有 `experiments` 块**，也没有任何地方记录「某个实验因为缺证据而以 maintain 结束」。载体只度量**聚合**的两臂速率与复杂度分桶，对「哪个实验被采用、哪个实验维持原状」一字未记。这与 AC-968 起源记录的是同一形态：机制全绿、载体存在，但退出条件的这一句没有任何判据读它。

3. **相邻 AC 读的是别的维度，都读不到处置。** AC-967 要求「achieved 的实验 AC 必须有 done 的 `goal_ac` 载体任务」——它判的是**任务状态背书**，不是「没有证据的实验以 maintain 结束」；AC-968/970/971/973 分别读两臂速率与 `ciLow`、两臂窗口边界、载体新鲜度、护栏块，四者都不读处置。AC-957..AC-966 十条是 `node --test <file> && task check <载体>` 形态，判的是某机制自己的测试与某任务的状态。

4. **在飞查重（立案轮）。** 全库 15 条在飞（`todo|ready|needs-human`）任务中，提到该子句逐字的有 **0** 条，提出 `experiments`/`disposition` 判据的也是 **0** 条：

   ```
   in-flight total: 15
   in-flight mentioning the maintain clause verbatim: []
   in-flight proposing a disposition/experiments-block AC: []
   ```

   在飞的 GOAL-918 AC 变更提案只有三条，且各自覆盖**别的**子句：`gap-goal918-complexity-matched-main-metric`（复杂度匹配，needs-human）、`gap-goal918-point-estimate-threshold-not-read-by-any-ac`（点估计 +10%，needs-human）、`gap-meta-call-ac-972-gitignored-quay-config-yml`（AC-972 的锚点，needs-human）。⇒ 本提案不是其中任何一条的重复。

### 三、提案（选项 a）：新增 AC 的逐字文本

**title**：`GOAL-918 的每个实验必须带一个证据派生的处置：没有 A/B 证据支持的实验以 maintain 结束，adopted 必须指向满足 +10% / CI 下界 >0 的读数与一条真实 done 的任务`

**criterion**（可复跑；干跑读数见第四节；⛔ 无 `$` / 反引号 / 双引号，可直接作为 `node -e "…"` 执行）：

```bash
node -e "const fs=require('fs'); const p='.quay/throughput-ab.json'; let d; try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('unreadable throughput carrier: '+e.message);process.exit(1)} const num=v=>typeof v==='number'&&Number.isFinite(v); const expected=[];for(let n=957;n<=966;n++)expected.push('AC-'+n); const ex=d.experiments; if(!ex||typeof ex!=='object'||Array.isArray(ex)){console.error('experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain');process.exit(1)} const bad=[]; if(ex.evaluated!==true)bad.push('experiments.evaluated='+JSON.stringify(ex.evaluated)+' (a not-evaluated disposition block must not read as a pass)'); const entries=Array.isArray(ex.entries)?ex.entries.filter(r=>r&&typeof r==='object'):null; if(!entries){console.error('experiments.entries is not an array, so dispositions cannot be enumerated');process.exit(1)} const seen={}; for(const r of entries){const ac=typeof r.ac==='string'?r.ac:null;if(!ac){bad.push('an entry carries no ac id');continue}if(seen[ac])bad.push('duplicate disposition entry for '+ac);seen[ac]=r} for(const ac of expected)if(!seen[ac])bad.push('no disposition recorded for experiment '+ac+' (a missing experiment must not be silently absorbed into maintain)'); for(const ac of Object.keys(seen))if(!expected.includes(ac))bad.push('entry '+ac+' is not one of the experiment ACs AC-957..AC-966'); for(const ac of expected){const r=seen[ac];if(!r)continue; const dp=r.disposition; if(dp!=='adopted'&&dp!=='maintain'){bad.push(ac+': disposition='+JSON.stringify(dp)+' (must be adopted or maintain)');continue} const ev=r.evidence; const evOk=ev&&typeof ev==='object'&&!Array.isArray(ev); const pe=evOk?ev.pointEstimate:null; const cl=evOk?ev.ciLow:null; const supporting=evOk&&num(pe)&&pe>=0.10&&num(cl)&&cl>0; if(dp==='adopted'){ if(!evOk){bad.push(ac+': adopted with no evidence (evidence is what licenses adoption; without it the experiment must end as maintain)');continue} if(!num(pe)||!(pe>=0.10))bad.push(ac+': adopted but evidence.pointEstimate='+JSON.stringify(pe)+' is not a numeric >= +10%'); if(!num(cl)||!(cl>0))bad.push(ac+': adopted but evidence.ciLow='+JSON.stringify(cl)+' is not numeric > 0'); const tid=typeof ev.taskId==='string'?ev.taskId.trim():''; if(!tid){bad.push(ac+': adopted evidence carries no taskId, so the reading is not anchored to a landed task')} else{const f='tasks/'+tid+'.md';let s=null;try{s=fs.readFileSync(f,'utf8')}catch(e){} if(s===null)bad.push(ac+': adopted evidence.taskId='+tid+' has no task file at '+f); else{let st=null;for(const l of s.split(String.fromCharCode(10))){const t=l.trim();if(t.startsWith('status:')){st=t.slice(7).trim();break}}if(st!=='done')bad.push(ac+': evidence.taskId='+tid+' is at status '+JSON.stringify(st)+', not done')}} } else { const reason=typeof r.reason==='string'?r.reason.trim():''; const nws=reason.split('').filter(c=>c.trim()!=='').length; if(nws<8)bad.push(ac+': maintain without a substantive reason (needs >=8 non-whitespace chars)'); if(supporting)bad.push(ac+': maintain contradicts its own evidence (pointEstimate='+pe+' >= 0.10 and ciLow='+cl+' > 0): record it as adopted or correct the evidence'); } } if(bad.length){console.error('experiment dispositions not satisfied: '+bad.join(' | '));process.exit(1)} const adopted=expected.filter(a=>seen[a].disposition==='adopted').length; console.log(JSON.stringify({experiments:expected.length,adopted:adopted,maintain:expected.length-adopted}));"
```

**expect**：`生产载体 .quay/throughput-ab.json 必须为 GOAL-918 的实验 AC-957..AC-966 逐个记录一个处置：① 处置集合与实验集合**双向相等**——缺一个实验、多一个非实验 AC、或同一 AC 重复记录，都必须点名失败（⛔ 缺席不得被静默折成 maintain，硬规则 3）；② 处置只能取 adopted / maintain，其它值失败；③ adopted 必须带 evidence，且 evidence.pointEstimate ≥ +10%、evidence.ciLow > 0、evidence.taskId 指向一个真实存在且 status=done 的任务文件（读数与落点都可核，⛔ 不再造一个自证布尔）；④ maintain 必须带 ≥8 个非空白字符的理由，且不得同时带着一份满足 adopted 门槛的读数（那是对自身的矛盾）；⑤ experiments.evaluated:false、缺 experiments 块、entries 不可枚举 各有独立失败原因，与「处置不合规」不同形（硬规则 3b）。⛔ 缺值不得读成 0；⛔ 不得用 fixture 满足（判据读生产载体）。`

**载体要带的形状**（供执行者实现；只要求判据读得到，不要求逐字照抄字段名）：

```json
"experiments": {
  "evaluated": true,
  "entries": [
    {"ac": "AC-957", "disposition": "maintain", "reason": "profile-only: reads git history, changes no production behaviour"},
    {"ac": "AC-960", "disposition": "adopted",  "evidence": {"taskId": "gap-early-gate-ratchet-import-boundary", "pointEstimate": 0.42, "ciLow": 0.03}}
  ]
}
```

**为什么这条 criterion 是测量而不是回声（硬规则 4）**：它**不读** producer 的任何自证量（`complexity.meetsGoal918ExitThreshold`、`complexity.relativeImprovement` 都不读），只读 ① 每个实验的处置、② 处置自带的那份读数、③ 读数所锚定的任务文件在盘上的真实 `status`。「adopted」不是声明就能成立：没有 evidence、evidence 不达门槛、或 evidence 指向一个不存在/非 done 的任务，分别以不同理由失败；「maintain」也不是垃圾桶：它必须说得出理由，并且不能与自己的读数自相矛盾。存在让它 exit 0 的合规形态（第四节正控制），而第二节负控制证明它不随 producer 的布尔变绿（不是恒真）。

### 四、谓词干跑（能取真、也能取假；未评估与不合规不同形）

全部干跑在 `/tmp/g918/arms/<arm>/` 的合成载体目录上进行；**生产载体只被只读复制，全程未被改写**（前后 sha256 与 mtime 逐字相同，见 Evidence）。正臂 = 生产载体原样 + 只补一个 `experiments` 块（AC-960 adopted，其余 maintain）。

| 臂 | 载体 | 读数 |
|---|---|---|
| 生产（只读复制） | 原样 | **exit 1** — `experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain` |
| 正控制 | 原样 + `experiments`（1 adopted / 9 maintain，adopted 的 taskId 是 done 任务） | **exit 0** — `{"experiments":10,"adopted":1,"maintain":9}` |
| 负控 ① 缺一个实验 | 删掉 AC-963 条目 | exit 1 — `no disposition recorded for experiment AC-963 (a missing experiment must not be silently absorbed into maintain)` |
| 负控 ② adopted 无证据 | AC-960 `{disposition:'adopted'}` | exit 1 — `AC-960: adopted with no evidence (evidence is what licenses adoption; without it the experiment must end as maintain)` |
| 负控 ③ 证据不达门槛（+6%） | `pointEstimate:0.06, ciLow:0.004` | exit 1 — `AC-960: adopted but evidence.pointEstimate=0.06 is not a numeric >= +10%` |
| 负控 ④ maintain 与自身读数矛盾 | 某 maintain 条目带 `pointEstimate:0.5, ciLow:0.1` | exit 1 — `AC-957: maintain contradicts its own evidence (pointEstimate=0.5 >= 0.10 and ciLow=0.1 > 0): record it as adopted or correct the evidence` |
| 负控 ⑤ 块未评估 | `experiments.evaluated=false` | exit 1 — `experiments.evaluated=false (a not-evaluated disposition block must not read as a pass)` |
| 负控 ⑥ 证据任务非 done | 同一载体，taskId 文件 `status: ready` | exit 1 — `AC-960: evidence.taskId=gap-demo-adopted is at status "ready", not done` |
| 负控 ⑦ 重复条目 | 复制 AC-957 条目 | exit 1 — `duplicate disposition entry for AC-957` |
| 负控 ⑧ 未声明处置值 | AC-958 `disposition:'kept'` | exit 1 — `AC-958: disposition="kept" (must be adopted or maintain)` |

⇒ 谓词有 8 个互相可区分的失败原因；「不可评估/缺块」与「处置与证据矛盾」与「证据不达门槛」与「枚举不对账」不同形；已有让它 exit 0 的合规形态。

### 五、与在飞任务的关系（不重复）

<!-- dedup-ref -->
`gap-goal918-complexity-matched-main-metric`（needs-human）提的是主指标**是否按复杂度匹配**；`gap-goal918-point-estimate-threshold-not-read-by-any-ac`（needs-human）提的是**聚合面**的 +10% 门槛；`gap-meta-call-ac-972-gitignored-quay-config-yml`（needs-human）提的是 AC-972 的锚点。三者都不读「每个实验的处置」。本提案**复用** +10% / CI 下界 >0 这两个数，但只把它们当作**单个实验 adopted 的准入条件**，不重判聚合两臂（那属于点估计提案/AC-968 的口径）；两者可各自裁决、互不代替。机制级查重：`grep -rln 'disposition' tasks/*.md` 在飞命中 0；`grep -rln '以 maintain 结束' tasks/*.md` 的在飞命中 0（命中的 4 条中 2 条已 done、1 条 superseded、1 条是 goal 正本本身）。

### 六、审阅决策点（人）

- **批准** ⇒ 在 goal store 新建第三节那条 criterion（编号由人分配）。它落地后第一次实跑仍是 **exit 1**，reason 逐字 `carrier has no experiments block …` —— 这是**正确的初始态**：处置判据已就位，等 producer 在现有载体上补一个 `experiments` 块才转绿；⛔ 不得为了让 AC 变绿而把缺块/缺实验补成 maintain。
- **语义必须先裁定的一点（本提案不替人决定）**：对「已经作为机制 land 成代码、但没有**逐实验** A/B 读数」的实验，`maintain` 应当读成「该实验的**结论**是维持原状（不声称该实验自己的收益）」，还是「代码回滚」？本 criterion 取前者（它只判**处置记录**，不回滚任何代码）。若人的裁定是后者，criterion 的 ③/④ 需换成「adopted 需逐实验 A/B 产物、maintain 需证明该机制不在生效面」的形态——那会变成另一条 AC，不是这条的放宽。
- **本提案刻意不覆盖的相邻子句**：退出条件同一句的「不通过降低验收换绿」今天只被 AC-968/970/971/973 以「缺值/未评估不得通过」的形态部分覆盖；是否再立一条「suite 未被降级」的 AC，由人决定。⛔ 不把它捆进本 criterion，避免一条判据判两件事。
- **批准时必须一并决定 AC-967 的载体义务**：新 AC 一旦 `achieved`，AC-967 要求至少有一条声明 `goal_ac: <新 AC>` 的任务真正 `done`。可选：让执行本提案的任务自己带 `goal_ac: <新 AC>`，或另立一条载体任务。⛔ 不得为绕开 AC-967 而放松它。
- **不批准** ⇒ 选项 (b)：把「没有证据支持的实验以 maintain 结束」从退出条件里删掉或降为 `## 非目标` 的说明性文字，并在 Resolution 显式记录这是**降低退出条件强度**，不是静默省略。

## AC

- [x] AC1 逐字子句在 goal 正文与本任务里都能机械命中：`grep -qF '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' goals/GOAL-918-*.md && grep -qF '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md` 退出 0。
- [x] AC2 复跑第二节第 1 条的逐条解析并贴出原始读数：16 条在域 AC 的 `titleHits` / `critHits` / `expHits` 对 `maintain|disposition|adopted|处置|降低验收` 全为空；若某条 title 或 criterion 开始读处置，本提案即失效，须把该读数写进 Resolution。
- [x] AC3 第三节的 criterion 可执行且能取假：在生产载体**只读复制**上 exit 1 并打印 `carrier has no experiments block`；正控制（只补分担置）exit 0 并打印 `{"experiments":10,"adopted":1,"maintain":9}`；负控 ②（adopted 无证据）与负控 ④（maintain 与自身读数矛盾）各 exit 1 并打印对应理由。⛔ 不改写生产 `.quay/throughput-ab.json`（前后 sha256 相同才算过）。
- [x] AC4 不重复性有读数：贴出 `in-flight mentioning the maintain clause verbatim: []` 与 `in-flight proposing a disposition/experiments-block AC: []`，以及三条在飞 GOAL-918 提案任务的 id 与 status。
- [x] AC5 未写 goal store：`git status --porcelain goals/` 为空；本任务的落地提交只含 `tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md`。

## DoD

人在本任务上作出决定并记录在 Resolution：**批准** ⇒ goal store 的真实载体（`goals/AC-*.md` 中的新条目或 `quay goal show <新 AC> --json`）里出现第三节那条 criterion，且它在生产载体上实跑时**要么** exit 0 并打印 adopted/maintain 计数（producer 已补 `experiments` 块），**要么** exit 1 且失败文本明确是缺 `experiments` 块（= 尚未实现，而非判据写错）；Resolution 同时写明该 AC 的 `goal_ac` 载体任务（满足 AC-967），以及第六节「maintain 的语义」一项的裁定结论。**不批准** ⇒ Resolution 写明理由与选项 (b) 的替代文本，并显式记录退出条件强度下降。两种终态下 `goals/` 都没有被本任务的执行者改动，GOAL/AC 状态一律不动。

## Touches

- tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md

⛔ 无源码/测试文件：本任务的产品是**提案文本 + 判据干跑读数**，唯一改动是它自己的任务文件；让 producer 真的带出 `experiments` 块是批准之后另一条执行任务，不在本任务的 Touches 与范围之内。

## Dark Axis

该轴仍暗，理由：本任务只提案一条 goal 判据并干跑它，不改变生产代码、延迟、并发或资源行为；无 L_D / L_G 轴读数可采。

## Evidence（立案轮读数，2026-12-12）

```
# 1) 逐字子句在 goal 正文命中 1 次
$ grep -c '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' goals/GOAL-918-*.md
1

# 2) 16 条在域 AC 的处置关键词扫描（title / criterion / expect 分开计）
{"acsScanned":16,"statuses":{"achieved":14,"active":2},"titleHits":[],"critHits":[],"expHits":[]}

# 3) 生产载体顶层键（无 experiments / 无逐实验处置记录）
{"hasExperiments":false,"hasGuardrails":false,"keys":["schema","version","generatedAt","readAt","evaluated","reason","detail","reasons","goal","goalAc","producer","producerCommand","root","method","inputs","baseline","candidate","changeAnchor","bootstrap","complexity"]}

# 4) 生产载体未被改写（干跑前后逐字相同）
before: a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd  2026-12-12 17:48:10.957357828 +0800
after:  a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd  2026-12-12 17:48:10.957357828 +0800

# 5) 在飞查重
in-flight total: 15
in-flight mentioning the maintain clause verbatim: []
in-flight proposing a disposition/experiments-block AC: []
GOAL-918 AC-change proposals in flight: gap-goal918-complexity-matched-main-metric:needs-human,
  gap-goal918-point-estimate-threshold-not-read-by-any-ac:needs-human,
  gap-meta-call-ac-972-gitignored-quay-config-yml:needs-human

# 6) 立案轮 merge-candidate 检查（task-granularity-advice.ts --touches <本任务文件> --json）
{"evaluated":true,"peersEvaluated":true,"substantiveInputs":[],"peers":[],"mentions":[]}
⇒ 无 Touches 重叠的在飞任务，独立立案。
```

## Resolution

**2026-12-12 — 人（本会话）裁定：批准（选项 a），并同时裁定 `maintain` 的语义。**

- 新 criterion 已写进 goal store：**AC-976**（status `draft`，由 goal-driver triage 激活；`goals/AC-976-…md`）。
- **语义裁定（逐字）：`maintain` 读作「该实验的结论是维持原状（不声称该实验自己的收益）」，不是代码回滚。** criterion 只判处置记录，不回滚任何代码。
- 生产载体首次实跑（本会话干跑，逐字）：`exit 1` — `experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain`。这是提案 DoD 允许的初始态（尚未实现，而非判据写错）；补 `experiments` 块是批准之后另一条执行任务。
- **AC-967 载体义务**：本任务自身携带 `goal_ac: AC-976`；执行者复核 AC1–AC5 并翻 done 后即满足 AC-967 的「至少一条声明 goal_ac 的任务 done」。producer 侧另由 goal-driver 机械立案（同 AC-972/973 的 `gap-meta-*` 模式）。
- 执行者只需复核 AC1–AC5 并勾选；⛔ 不得再改 `goals/`（AC5 仍然有效）。

## Verification（执行轮，2026-12-12）

执行者按 Resolution 复核 AC1–AC5，逐条复跑并贴原始读数。⛔ 未改 `goals/`（AC5 仍然有效）。

### AC1 — 逐字子句在 goal 正文与本任务里都能机械命中

```
$ grep -qF '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' goals/GOAL-918-*.md   # exit 0
$ grep -qF '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md   # exit 0
$ grep -c '没有证据支持的实验以 maintain 结束，不通过降低验收换绿。' goals/GOAL-918-*.md
1
```

### AC2 — 逐条解析在域 AC 的处置关键词（title / criterion / expect 分开计）

立案轮的 16 条读数**逐字复现**（AC-957..AC-973 去掉 AC-969）：

```
{"acsScanned":16,"statuses":{"achieved":14,"active":2},"titleHits":[],"critHits":[],"expHits":[]}
```

今日全量（19 条；AC-974/975/976 为立案后新增）——**唯一命中者是本提案自己的 AC-976**：

```
ALL  : {"acsScanned":19,"statuses":{"achieved":14,"active":4,"draft":1},"titleHits":[{"id":"AC-976","field":"title","hits":["maintain","adopted","处置"]}],"critHits":[{"id":"AC-976","field":"criterion","hits":["maintain","disposition","adopted"]}],"expHits":[{"id":"AC-976","field":"expect","hits":["maintain","adopted","处置"]}]}
EXCL.: {"acsScanned":18,"statuses":{"achieved":14,"active":4},"titleHits":[],"critHits":[],"expHits":[]}
```

⇒ 除 AC-976 本身外，**18 条在域 AC 三处全为空**；提案识别的缺口未被任何其它 AC 覆盖（AC-976 正是本提案落进 goal store 的那条）。

### AC3 — 第三节 criterion 可执行且能取假

判据从 goal store 的 `goals/AC-976-*.md` 的 YAML `criterion` 字段**原样提取**（`node /tmp/g918/extract-criterion.mjs`，3609 bytes）后逐臂执行；生产载体只被**只读复制**到 `/tmp/g918/arms/production/`，全程未被改写。

```
=== production : exit=1
experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain

=== positive : exit=0
{"experiments":10,"adopted":1,"maintain":9}

=== neg1-missing : exit=1
experiment dispositions not satisfied: no disposition recorded for experiment AC-963 (a missing experiment must not be silently absorbed into maintain)

=== neg2-adopted-no-evidence : exit=1
experiment dispositions not satisfied: AC-960: adopted with no evidence (evidence is what licenses adoption; without it the experiment must end as maintain)

=== neg3-below-threshold : exit=1
experiment dispositions not satisfied: AC-960: adopted but evidence.pointEstimate=0.06 is not a numeric >= +10%

=== neg4-maintain-contradicts : exit=1
experiment dispositions not satisfied: AC-957: maintain contradicts its own evidence (pointEstimate=0.5 >= 0.10 and ciLow=0.1 > 0): record it as adopted or correct the evidence

=== neg5-not-evaluated : exit=1
experiment dispositions not satisfied: experiments.evaluated=false (a not-evaluated disposition block must not read as a pass)

=== neg6-task-not-done : exit=1
experiment dispositions not satisfied: AC-960: evidence.taskId=gap-goal918-point-estimate-threshold-not-read-by-any-ac is at status "ready", not done

=== neg7-duplicate : exit=1
experiment dispositions not satisfied: duplicate disposition entry for AC-957

=== neg8-bad-disposition : exit=1
experiment dispositions not satisfied: AC-958: disposition="kept" (must be adopted or maintain)
```

生产载体未被改写（前后 sha256 **与 mtime 逐字相同**）：

```
before: a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd  2026-12-12 17:48:10.957357828 +0800
after:  a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd  2026-12-12 17:48:10.957357828 +0800
```

⇒ 谓词可执行、能取假（8 个互相可区分的失败原因），且有让它 exit 0 的合规形态。

### AC4 — 不重复性读数

```
in-flight total (excluding this proposal): 12
in-flight mentioning the maintain clause verbatim (excluding self): []
in-flight proposing a disposition/experiments-block AC (raw regex, excluding self): ["gap-meta-call-lift-or-explicitly-park-the-20h-delibera:todo","gap-routine-semantic-dedup-scan-release-branch-prefix:needs-human"]
```

两条 raw 命中经逐条核对**均为误报**：前者的命中是路径 `experiments/quay-perpetual-stream/scripts/...`（不是 `experiments` 块），后者是一个与本主题无关的 `## Disposition` 小节。⇒ 实质重复数 **0**。

三条 GOAL-918 提案任务的当前 id 与 status（立案时三条都是 needs-human；其中两条其后获批准并落地为 AC-974 / AC-975）：

```
gap-goal918-complexity-matched-main-metric -> status=done goal_ac=AC-975
gap-goal918-point-estimate-threshold-not-read-by-any-ac -> status=done goal_ac=AC-974
gap-meta-call-ac-972-gitignored-quay-config-yml -> status=needs-human goal_ac=null
```

### AC5 — 未写 goal store

```
$ git status --porcelain goals/
（空）
```

本任务的落地提交只含 `tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md`。

### ADR-007 暗轴

`dark-axis-record-check.ts` 判定 `state=DISCLAIMED`（line 122，退出 0）——沿用任务体内既有的「该轴仍暗，理由：…」声明，本执行轮不改变其成立性。

## Blocker

**2026-12-12T12:27:39.782Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-goal918-maintain-disposition-not-read-by-any-ac.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-goal918-maintain-disposition-not-read-by-any-ac -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：51d219d7-7fb2-4b15-b794-007af7fe417c
