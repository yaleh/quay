---
id: gap-goal918-complexity-matched-main-metric
title: GOAL-918 退出条件的「主指标…按 changed-lines、Touches 数和 test tier
  匹配复杂度」没有任何判据读：提案（选项 a）新增一条 AC，把 A/B 改进判成每个可评估复杂度分层内成立且未分层落地数显式披露
status: ready
labels:
  - gap
  - goal-sufficiency
  - performance
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-975
---
## Proposal

**这是一份提案，不直接改 goal store。** 提案类型 = 选项 (a)：为 GOAL-918 新增一条 AC（编号由人在 goal store 分配；正文暂称「复杂度匹配 AC」），其 criterion 从与 AC-968 / AC-970 / AC-971 **同一个**生产载体 `.quay/throughput-ab.json` 的两臂**分层计数**重算主指标的复杂度匹配证据，把退出条件里目前**没有任何判据读**的那个子句变成可判定终态。本任务停在 `needs-human`，由人审阅批准后才进 goal store。

### 一、逐字引用：当前未被覆盖的退出条件

> 主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度。

该句出自 GOAL-918 body 的 `## 统一指标与退出条件` 节首句（`grep -c` 在 `goals/GOAL-918-*.md` 命中 1 次，读数见 Evidence #1）。它不是一个附注，而是**主指标的定义**：被比较的那个数必须是按三条复杂度轴（changed-lines、Touches 数、test tier）匹配过的，而不是一个聚合速率。

### 二、为什么现有 AC 集不覆盖它（读数，非推测）

1. **criterion 零命中。** 15 条在域 AC（AC-957..AC-972，`status!=draft`）逐条解析 `criterion` 与 `expect`，关键词 `changedLines|changed-lines|touchesCount|testTier|test tier|complexity|匹配复杂度` 的读数逐字：

   ```
   {"scanned":15,"critHits":[],"expHits":["AC-957","AC-958","AC-959","AC-960","AC-961","AC-962","AC-963","AC-964","AC-965","AC-966"]}
   ```

   ⇒ **`criterion` 命中 0 条**。那 10 条 `expect` 命中全部来自同一句固定散文 `... the matched-complexity tasks/h plus first-landing/rework/regression/human-intervention guardrails stated in its body`——它把「匹配复杂度」**委派给载体任务的正文**，既不是对 A/B 读数本身的判据，`expect` 又只是散文（`task check` 不执行它）。这正是 AC-968 当初被新增出来的同一种缺口形态（机制全绿而目标的主指标没人判）。
   ⚠️ 同族 `gap-goal918-point-estimate-threshold-not-read-by-any-ac` 第二节写的是 `{"scanned":15,"hits":[]}`；本任务实测该扫描**有 10 条 expect 命中**（上述委派句），它那条 `hits:[]` 是解析口径漏掉了 expect 的折叠值，不是「这个词一次都没出现」——直接引用那个读数会得出「零出现」的错误结论。

2. **四条读载体的 AC 都不读 `complexity` 块。** AC-968 只读 `baseline/candidate.acceptedLandedTasksPerHour`、`candidate.landedTasks`、`bootstrap.ciLow`；AC-970 只读两臂窗口边界与 `candidate.landedTasks`；AC-971 只读 `candidate.windowEnd` 的新鲜度；AC-972（active）读 `.quay/config.yml` 的 routine 声明。四条里没有任何一条读 `complexity.baseline.buckets` / `complexity.candidate.buckets` / `method.complexity.boundaries`。

3. **证据已经躺在载体里，只是没人读。** `complexity.baseline.buckets[]` 与 `complexity.candidate.buckets[]` 已按同一套 `method.complexity.boundaries`（changedLines `0-50`/`51-200`/`>200`；touches `1-3`/`4-8`/`>8`；testTier `none`/`unit`/`e2e`）分桶，floor=`5`。而两臂的任务结构差异很大（读数见 Evidence #2）：

   | 轴 | baseline | candidate |
   |---|---|---|
   | Touches `>8` | 16/35 = 45.7% | 6/48 = 12.5% |
   | Touches `1-3` | 7/35 = 20.0% | 17/48 = 35.4% |
   | changedLines `>200` | 26/35 = 74.3% | 24/48 = 50.0% |
   | changedLines `0-50` | 2/35 = 5.7% | 11/48 = 22.9% |

   ⇒ 「+390% 的聚合提升」（`complexity.relativeImprovement=3.8987753848650435`）是在**两臂结构不同**的基础上算出来的；按 baseline 桶 n 加权后，三轴的分层提升分别是 **3.877 / 4.742 / 4.742**（本会话由**现有字段**重算，见 Evidence #3）。提升分层后仍为正——但**没有任何 AC 要求它必须为正**：只要某次重测出现「轻桶大涨、重桶不涨甚至下降」，退出条件首句就被违反，而 15 条在域 AC 全绿。

4. **两臂都存在「未分层落地」的静默缺口（硬规则 3b）。** baseline 三轴分桶 n 合计 35，而 `baseline.landedTasks=36`（1 条无任何披露）；candidate 三轴合计 48，而 `candidate.landedTasks=51`（`complexity.candidate.nMissingMerge=3`）。⇒ 当前载体在**分布层面把「未评估」当成了「不在场」**：一条没有 landing merge 或没有可读 diff 的落地，既不进任何桶、也不在任何地方被计为一个数。这正是退出条件非目标里「不把缺失载体补零」的同一形态。

### 三、提案（选项 a）：新增 AC 的逐字文本

**title**：`GOAL-918 的主指标必须按复杂度匹配：A/B 改进须在 changed-lines / Touches / test-tier 的每个可评估分层内成立，两臂未分层的落地数必须显式披露`

**criterion**（可复跑；干跑读数见第四节）：

```
node -e "const fs=require('fs'); const p='.quay/throughput-ab.json'; let d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('unreadable throughput carrier: '+e.message);process.exit(1)} const num=v=>typeof v==='number'&&Number.isFinite(v); const bad=[]; const cx=d.complexity||{},method=((d.method||{}).complexity)||{}; const bnd=method.boundaries||{}; const floor=num(method.floor)?method.floor:null; if(floor===null)bad.push('method.complexity.floor missing => nothing declares which strata are evaluable'); const axes=['changedLines','touches','testTier']; const b=d.baseline||{},c=d.candidate||{}; if(b.evaluated!==true)bad.push('baseline.evaluated='+JSON.stringify(b.evaluated)+' (a not-evaluated arm must not read as a complexity-matched pass)'); if(c.evaluated!==true)bad.push('candidate.evaluated='+JSON.stringify(c.evaluated)+' (a not-evaluated arm must not read as a complexity-matched pass)'); const bH=b.windowHours,cH=c.windowHours; if(!num(bH)||!(bH>0))bad.push('baseline.windowHours='+JSON.stringify(bH)+' => per-stratum rates are not computable (null is not 0)'); if(!num(cH)||!(cH>0))bad.push('candidate.windowHours='+JSON.stringify(cH)+' => per-stratum rates are not computable'); if(!Number.isInteger(b.landedTasks))bad.push('baseline.landedTasks is not an integer => coverage cannot be reconciled'); if(!Number.isInteger(c.landedTasks))bad.push('candidate.landedTasks is not an integer => coverage cannot be reconciled'); const m=cx.matched; if(!m||typeof m!=='object'){console.error('complexity matching not established: carrier has no complexity.matched block — the headline accepted-landed-tasks/h is an UNMATCHED aggregate, while GOAL-918 requires the main metric to be complexity-matched on changed-lines / Touches / test tier');process.exit(1)} if(m.evaluated!==true)bad.push('complexity.matched.evaluated='+JSON.stringify(m.evaluated)+' (not-evaluated must not read as a pass)'); const cov=m.coverage||{}; const rowsOf=arm=>{const s=(cx[arm]||{}).buckets;return Array.isArray(s)?s.filter(r=>r&&typeof r.axis==='string'&&typeof r.bucket==='string'):[]}; const arms={baseline:{rows:rowsOf('baseline'),landed:b.landedTasks,hours:bH},candidate:{rows:rowsOf('candidate'),landed:c.landedTasks,hours:cH}}; const report={}; for(const axis of axes){ const declared=bnd[axis]; if(!Array.isArray(declared)||declared.length===0){bad.push('method.complexity.boundaries.'+axis+' missing => matched strata have no declared buckets to be computed on');continue} for(const name of ['baseline','candidate']){ const arm=arms[name]; if(!arm.rows.length)continue; const got=arm.rows.filter(r=>r.axis===axis).map(r=>r.bucket); for(const x of declared)if(!got.includes(x))bad.push(name+' '+axis+' omits declared bucket '+x); for(const g of got)if(!declared.includes(g))bad.push(name+' '+axis+' carries undeclared bucket '+g+' (post-hoc buckets could be tuned to pass)'); } const counts=name=>{const rows=arms[name].rows.filter(r=>r.axis===axis);const n={};for(const r of rows)n[r.bucket]=Number.isInteger(r.n)?r.n:null;return n}; const bN=counts('baseline'),cN=counts('candidate'); const sum=n=>Object.values(n).reduce((a,v)=>a+(Number.isInteger(v)?v:0),0); const sB=sum(bN),sC=sum(cN); const cvg=cov[axis]||{}; for(const side of [['baseline',sB,arms.baseline.landed],['candidate',sC,arms.candidate.landed]]){ const e=cvg[side[0]]||{}; if(!Number.isInteger(e.bucketed)||!Number.isInteger(e.unbucketed)){bad.push('complexity.matched.coverage.'+axis+'.'+side[0]+' must declare integer bucketed/unbucketed => a landing that could not be bucketed must be reported, never silently dropped');continue} if(e.bucketed!==side[1])bad.push('complexity.matched.coverage.'+axis+'.'+side[0]+'.bucketed='+e.bucketed+' disagrees with the carrier buckets own n sum '+side[1]); if(side[1]+e.unbucketed!==side[2])bad.push('complexity.matched.coverage.'+axis+'.'+side[0]+' does not reconcile with landedTasks: '+side[1]+' bucketed + '+e.unbucketed+' unbucketed != '+side[2]); } if(floor===null||!num(bH)||!(bH>0)||!num(cH)||!(cH>0))continue; const strata=declared.map(bk=>{const xb=bN[bk],xc=cN[bk];const ok=Number.isInteger(xb)&&Number.isInteger(xc);const ev=ok&&xb>=floor&&xc>=floor;return {bucket:bk,baselineN:ok?xb:null,candidateN:ok?xc:null,evaluated:ev,baselineRate:ev?xb/bH:null,candidateRate:ev?xc/cH:null,ratio:ev?(xc/cH)/(xb/bH):null}}); const ev=strata.filter(s=>s.evaluated); if(ev.length===0){bad.push('matched '+axis+': no stratum has n>='+floor+' in BOTH arms => the improvement cannot be checked inside any complexity stratum on this axis');continue} for(const s of ev)if(!(s.ratio>=1))bad.push('matched '+axis+'/'+s.bucket+': candidate '+s.candidateRate.toFixed(4)+' landed/h vs baseline '+s.baselineRate.toFixed(4)+' landed/h => ratio '+s.ratio.toFixed(3)+' < 1 (the headline improvement does not hold inside this complexity stratum)'); const w=ev.reduce((a,s)=>a+s.baselineN,0); const mRatio=ev.reduce((a,s)=>a+(s.baselineN/w)*s.ratio,0); if(!(mRatio>1))bad.push('matched '+axis+': baseline-weighted stratum ratio '+mRatio.toFixed(3)+' is not > 1 => the improvement does not survive complexity matching on this axis'); const claim=(m.ratioByAxis||{})[axis]; if(claim!==undefined&&claim!==null){ if(!num(claim)||Math.abs(claim-mRatio)>1e-6*Math.max(1,Math.abs(mRatio)))bad.push('complexity.matched.ratioByAxis.'+axis+'='+JSON.stringify(claim)+' disagrees with the recomputed baseline-weighted stratum ratio '+mRatio.toFixed(6)); } report[axis]={matchedRatio:+mRatio.toFixed(3),strata:strata.map(s=>({bucket:s.bucket,baselineN:s.baselineN,candidateN:s.candidateN,ratio:s.ratio===null?null:+s.ratio.toFixed(3),evaluated:s.evaluated})),coverage:cvg}; } if(bad.length){console.error('complexity matching not established: '+bad.join(' | '));process.exit(1)} console.log(JSON.stringify({matched:true,axes:report}));"
```

**expect**：`生产载体 .quay/throughput-ab.json 必须让主指标的 A/B 比较按 method.complexity.boundaries 的三条轴分层成立：① 两臂每个轴的分桶 id 与声明边界逐字一致（不允许多桶、漏桶或事后调过的桶）；② 每个轴至少有一个在两臂都达到 method.complexity.floor 的分层，且每个可评估分层的候选速率（bucket n / candidate.windowHours）不低于基线速率（bucket n / baseline.windowHours），按 baseline n 加权的分层比 >1；③ 每个轴每个臂的 bucketed（= 桶 n 之和）+ unbucketed 必须等于该臂 landedTasks，unbucketed 必须显式声明——未分层的落地不得被静默丢弃。任一臂 evaluated:false、缺 matched 块、任一分层比 <1、或覆盖率不对账 ⇒ 失败。⛔ 缺值不得读成 0；⛔ 不得用 fixture 满足（判据读生产载体）；⛔ 不以 producer 自报的布尔/比值代替重算。`

**载体要带的形状**（供执行者实现；只要求判据读得到，不要求逐字照抄字段名）：`complexity.matched = { evaluated: true, coverage: { <axis>: { baseline: {bucketed, unbucketed}, candidate: {bucketed, unbucketed} }, ... } }`。`coverage` 是本提案唯一新增的**声明**；分层速率与加权比由判据从两臂**已有的** `complexity.<arm>.buckets[].n` 与 `windowHours` 重算——⛔ 不再造一份可与实际漂移的派生统计（单一真相源）。

**为什么这条 criterion 是测量而不是回声（硬规则 4）**：它不读 producer 的任何布尔/比值（`meetsGoal918ExitThreshold`、`complexity.relativeImprovement` 都不读），而是从两臂分桶计数与各自窗口小时数**重算**速率与分层比；producer 若同时声明 `complexity.matched.ratioByAxis[axis]`，只用于**对账**（与重算值不一致即失败），因此一个陈旧或写死的 claim 不能把它变绿。`evaluated:false` / 缺块 / 缺 coverage 各有独立失败原因，与「低于阈值」不同形（硬规则 3b）。

### 四、谓词干跑（能取真、也能取假；缺值/未评估与越线不同形）

干跑一律在 `/tmp/goal918-cm/arms/<arm>/.quay/throughput-ab.json` 的合成载体上进行；生产载体只被**只读复制**，全程未被改写（Evidence #4）。正臂 = 生产载体原样 + 只补 `complexity.matched.coverage`。

| 臂 | 载体 | 读数 |
|---|---|---|
| 生产（只读复制） | 原样 | exit 1 — `complexity matching not established: carrier has no complexity.matched block — the headline accepted-landed-tasks/h is an UNMATCHED aggregate…` |
| 正控制 | 原样 + `coverage`（baseline 35+1 / candidate 48+3，三轴同） | exit 0 — `{"matched":true,"axes":{…"changedLines":{"matchedRatio":3.877,…},"touches":{"matchedRatio":4.742,…},"testTier":{"matchedRatio":4.742,…}}}` |
| 负控 ① 覆盖不对账 | `coverage.touches.candidate.unbucketed=0` | exit 1 — `coverage.touches.candidate does not reconcile with landedTasks: 48 bucketed + 0 unbucketed != 51` |
| 负控 ② 分层内倒退 | candidate `changedLines >200` n=6（coverage 同步改 30+21） | exit 1 — `matched changedLines/>200: candidate 0.2882 landed/h vs baseline 0.3611 landed/h => ratio 0.798 < 1` |
| 负控 ③ 臂未评估 | `candidate.evaluated=false` | exit 1 — `candidate.evaluated=false (a not-evaluated arm must not read as a complexity-matched pass)` |
| 负控 ④ 事后调桶 | candidate touches 的 `>8` 改名 `9-99` | exit 1 — `candidate touches omits declared bucket >8 \| candidate touches carries undeclared bucket 9-99` |
| 负控 ⑤ 块未评估 | `complexity.matched.evaluated=false` | exit 1 — `complexity.matched.evaluated=false (not-evaluated must not read as a pass)` |
| 负控 ⑥ 载体缺失 | 目录里没有 `.quay/throughput-ab.json` | exit 1 — `unreadable throughput carrier: ENOENT…` |

⇒ 谓词有独立可区分的失败原因，「不可测量/未评估」与「匹配后倒退」与「覆盖率不对账」不同形；存在让它 exit 0 的合规形态（干跑已取到），而负控 ② 证明它不随聚合提升变绿（不是恒真）。

### 五、与在飞任务的关系（不重复）

<!-- dedup-ref -->
`gap-goal918-guardrails-not-read-by-any-ac`（`ready`）覆盖护栏子句（首次落地率 / worker rounds per task P50,P95 / 回归与人工干预），其正文逐字：`本提案只提护栏这三条子句，遵循「一条 AC 一个判据」。`——它不触本条的复杂度轴。`gap-goal918-point-estimate-threshold-not-read-by-any-ac`（`needs-human`）提的是**聚合面上的 +10% 门槛**（从 `baseline/candidate.acceptedLandedTasksPerHour` 重算）；本条提的是**这个比较本身是否按复杂度匹配**，判据阈值只取 `>1`（不重复那条 +10%）。两者可各自裁决、互不代替。`gap-goal918-throughput-ab-carrier-freshness-refresh`（`ready`，`goal_ac: AC-971`）是载体的**新鲜度产出者**；`AC-973` 是 `draft`（护栏），判据读 `guardrails` 块；`gap-meta-call-ac-972-gitignored-quay-config-yml`（`needs-human`）读 `.quay/config.yml`。机制级查重：`grep -rl 'complexity.matched' tasks/*.md` 在飞命中 0；`grep -rln '匹配复杂度' tasks/*.md` 的在飞命中仅 `gap-goal918-guardrails-not-read-by-any-ac` 第 23 行——那是它对 goal 正文整段的逐字引用，不是一条覆盖本子句的提案。⇒ 无重复立案。

⚠️ 与 `gap-goal918-point-estimate-threshold-not-read-by-any-ac` 的**交互须由人一次裁定**：若两条都批准，则退出条件的 `点估计至少 +10%` 应对**哪一条数**生效——聚合速率，还是本条重算出的 baseline 加权分层比（本提案建议后者，因为它才是「按复杂度匹配的主指标」）。本任务的 criterion 故意只要求分层比 `>1`，把 +10% 的门槛留给那条提案/人的裁定，避免同一句阈值被两条 AC 以不同口径各判一次。

### 六、审阅决策点（人）

- **批准** ⇒ 在 goal store 新建第三节那条 criterion（编号由人分配）。它的初始态是 **exit 1**（载体缺 `complexity.matched`），执行任务只需让 `throughput-ab.ts` 在现有分桶之上补一个 `matched.coverage` 声明；正控制证明一旦补上即 exit 0，不需要新仪表。
- **批准时必须一并决定 AC-967 的载体义务**：新 AC 一旦被 goal-driver 判为 `achieved`，AC-967 要求至少有一条声明 `goal_ac: <新 AC>` 的任务真正 `done`。可选：让执行本提案的任务自己带 `goal_ac: <新 AC>`，或另立一条载体任务。⛔ 不得为绕开 AC-967 而放松它。
- **不批准** ⇒ 选项 (b)：把「按 changed-lines、Touches 数和 test tier 匹配复杂度」降级为参考性说明（或改写成「匹配证据可在任务体中给出」），并在 Resolution 明确记录这是**降低退出条件强度**，不是静默省略。

## AC

- [x] AC1 逐字子句在 goal 正文与本任务里都能机械命中：`grep -qF '主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度' goals/GOAL-918-*.md && grep -qF '主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度' tasks/gap-goal918-complexity-matched-main-metric.md` 退出 0。
- [x] AC2 复跑第二节的逐条解析并**贴出原始读数**：15 条在域 AC 的 criterion 命中为 0，expect 命中为那 10 条委派句；若任何一条 criterion 开始读复杂度轴（`critHits` 非空），本提案即失效，须把该读数写进 Resolution。
- [x] AC3 第三节的 criterion 可执行且能取假：在生产载体**只读复制**上退出 1 并打印 `carrier has no complexity.matched block`；正控制（只补 coverage）退出 0 并打印三轴 `matchedRatio`；负控 ②（某可评估分层比 <1）退出 1 并打印 `ratio … < 1`；负控 ③（臂未评估）退出 1 并打印 `a not-evaluated arm must not read as a complexity-matched pass`。⛔ 不改写生产 `.quay/throughput-ab.json`。
- [x] AC4 不重复性有读数：贴出 `grep -rl 'complexity.matched' tasks/*.md`（在飞=0）、`grep -rln '匹配复杂度' tasks/*.md`（在飞=1，且该命中是 guardrails 提案对 goal 正文的逐字引用）与本任务立案时四个相关任务的状态（`gap-goal918-guardrails-not-read-by-any-ac` / `gap-goal918-point-estimate-threshold-not-read-by-any-ac` / `gap-goal918-throughput-ab-carrier-freshness-refresh` / `gap-meta-call-ac-972-gitignored-quay-config-yml`）。
- [x] AC5 未写 goal store：`git status --porcelain goals/` 为空；本任务的落地提交只含 `tasks/gap-goal918-complexity-matched-main-metric.md`。

## DoD

人在本任务上作出决定并记录在 Resolution：**批准** ⇒ goal store 的真实载体（`goal show <新 AC> --json` 或 `goals/AC-*.md`）里出现第三节那条 criterion，且它在生产载体上实跑时**要么** exit 0 并打印三轴 baseline 加权分层比（producer 已补 `complexity.matched.coverage`），**要么** exit 1 且失败文本明确是缺 `complexity.matched`（= 尚未实现，而非判据写错）；Resolution 同时写明该 AC 的 `goal_ac` 载体任务（满足 AC-967）。**不批准** ⇒ Resolution 写明理由与选项 (b) 的替代文本，并显式记录退出条件强度下降。两种终态下 `goals/` 都没有被本任务的执行者改动，GOAL/AC 状态一律不动。

## Touches

- tasks/gap-goal918-complexity-matched-main-metric.md

⛔ 无源码/测试文件：本任务的产品是**提案文本 + 判据干跑读数**，唯一改动是它自己的任务文件；让 producer 真的带出 `complexity.matched.coverage` 是批准之后另一条执行任务，不在本任务的 Touches 与范围之内。

## Dark Axis

该轴仍暗，理由：本任务只提案一条 goal 判据并干跑它，不改变生产代码、延迟、并发或资源行为；无 L_D / L_G 轴读数可采。

## Evidence（立案轮读数，2026-12-12）

```
# 1) 逐字子句在 goal 正文命中 1 次
$ grep -c '主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度' goals/GOAL-918-*.md
1

# 2) 两臂复杂度分布（由载体现有字段算出）
baseline landed=36; candidate landed=51, rows=48, nMissingMerge=3
changedLines baseline [0-50=2 (5.7%), 51-200=7 (20.0%), >200=26 (74.3%)] total=35
             candidate [>200=24 (50.0%), 0-50=11 (22.9%), 51-200=13 (27.1%)] total=48
touches     baseline [1-3=7 (20.0%), 4-8=12 (34.3%), >8=16 (45.7%)] total=35
             candidate [1-3=17 (35.4%), 4-8=25 (52.1%), >8=6 (12.5%)] total=48
testTier    baseline [none=6 (17.1%), unit=29 (82.9%), e2e=0 (0.0%)] total=35
             candidate [unit=40 (83.3%), none=8 (16.7%)] total=48

# 3) 正控制（只补 coverage）下的三轴 baseline 加权分层比
changedLines matchedRatio=3.877 (strata: 51-200 ratio 6.422; >200 ratio 3.192; 0-50 not evaluable n_b=2<5)
touches     matchedRatio=4.742 (1-3 8.398; 4-8 7.204; >8 1.297)
testTier    matchedRatio=4.742 (none 4.611; unit 4.770; e2e not evaluable n_b=0<5)

# 4) 生产载体未被改写（只读复制到 /tmp）
$ ls -la .quay/throughput-ab.json
-rw-rw-r-- 1 yale yale 29242 Dec 12 03:49 .quay/throughput-ab.json

# 5) 在飞查重
$ grep -rl 'complexity.matched' tasks/*.md | xargs grep -lE '^status: (todo|ready|needs-human)$'   # 无输出
$ grep -rln '匹配复杂度' tasks/*.md  →  tasks/gap-goal918-guardrails-not-read-by-any-ac.md:23（引用 goal 正文）
```

## Resolution

**2026-12-12 — 人（本会话）裁定：批准（选项 a），并要求批准前重取分层读数。**

- 新 criterion 已写进 goal store：**AC-975**（status `draft`，由 goal-driver triage 激活；`goals/AC-975-…md`）。
- **重取的分层读数**（本会话只读；载体 `.quay/throughput-ab.json`，generatedAt `2026-12-12T09:48:09.574Z`）：
  - baseline：landed=36、windowHours=72、rate=0.5；buckets changedLines {0-50:2, 51-200:7, >200:26}、touches {1-3:7, 4-8:12, >8:16}、testTier {none:6, unit:29, e2e:0}。
  - candidate：landed=66、windowHours=34.792249166666664、rate=1.8969742279045436、rows=63（unbucketed=3 ⇒ 63+3=66 对账）；分布 changedLines {>200:35, 0-50:13, 51-200:15}、touches {1-3:20, 4-8:36, >8:7}、testTier {unit:53, none:10}。
  - baseline 加权分层比：**changedLines 3.135**（51-200 4.434；>200 2.786；0-50 n=2<floor=5 不可评估）、**touches 3.725**（1-3 5.913；4-8 6.208；**>8 0.905**）、**testTier 3.725**（none 3.449；unit 3.782；e2e n=0 不可评估）。
- ⚠️ **实质发现（批准时即披露）**：`touches >8` 分层候选速率 `7/34.79h = 0.2012/h` 低于基线 `16/72h = 0.2222/h`，分层比 **0.905 < 1** ⇒ 一旦 producer 补上 `complexity.matched` 块，AC-975 会在该轴如实翻红。立案时该层比为 1.297（candidate landed=51），是候选臂增长后翻转的；这是对 GOAL-918 退出条件的真实读数，⛔ 不得为换绿改阈值、删分层或改口径。
- criterion 首次实跑（干跑，逐字）：`exit 1` — `complexity matching not established: carrier has no complexity.matched block — …`。这是提案 DoD 允许的初始态（尚未实现，而非判据写错）。
- **AC-967 载体义务**：本任务自身携带 `goal_ac: AC-975`；producer 侧另由 goal-driver 机械立案（同 AC-972/973 的 `gap-meta-*` 模式），其任务也会声明 `goal_ac: AC-975`。
- 执行者只需复核 AC1–AC5 并勾选；⛔ 不得再改 `goals/`（AC5 仍然有效）。

## 执行轮复核（worker，2026-12-12）

> 批准后执行轮逐条复核的读数。`goals/` 未被本任务改动（AC5）；所有干跑载体都是
> `/data/home/yale/work/quay/.quay/throughput-ab.json` 的**只读复制**，构造在 `/tmp/goal918-cm-exec/arms/`；
> 生产载体运行前后不变（`sha256=a5e4538e335f57625b4bcbe1bccbd7d03b20fe4a6ef7bf4008cefe6e897385dd`，
> `mtime=2026-12-12 17:48:10 +0800`，`generatedAt=2026-12-12T09:48:09.574Z`）。

**AC1** — 逐字执行（worktree 内），退出码与命中次数：
```
$ grep -qF '主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度' goals/GOAL-918-*.md \
  && grep -qF '主指标只计完整验收后 landed task/h，并按 changed-lines、Touches 数和 test tier 匹配复杂度' tasks/gap-goal918-complexity-matched-main-metric.md
$ echo $?
0
# 命中次数：goals/GOAL-918-*.md = 1；tasks/gap-goal918-…-metric.md = 3
```

**AC2** — 同口径重跑（`quay goal list --goal GOAL-918 --json`，取 AC-957..AC-972 且 `status != draft`；
关键词 `changedLines|changed-lines|touchesCount|testTier|test tier|complexity|匹配复杂度`）：
```json
{"scanned":15,"ids":["AC-957","AC-958","AC-959","AC-960","AC-961","AC-962","AC-963","AC-964","AC-965","AC-966","AC-967","AC-968","AC-970","AC-971","AC-972"],"critHits":[],"expHits":["AC-957","AC-958","AC-959","AC-960","AC-961","AC-962","AC-963","AC-964","AC-965","AC-966"]}
```
⇒ `critHits` 仍为空、`expHits` 仍恰为那 10 条委派句 ⇒ 没有既有 criterion 开始读复杂度轴，AC2 的反面条件未触发。

**AC3** — 从 goal store 读出的 AC-975 criterion（`quay goal show AC-975 --json`，5830 字符）逐字执行；每臂一个只读合成载体：

| 臂 | 构造 | exit | 逐字读数（截取） |
|---|---|---|---|
| prod-copy | 生产载体原样 | 1 | `complexity matching not established: carrier has no complexity.matched block — the headline accepted-landed-tasks/h is an UNMATCHED aggregate, …` |
| pos-literal | 生产载体 + 只补 `complexity.matched.coverage` | **1** | `matched touches/>8: candidate 0.2012 landed/h vs baseline 0.2222 landed/h => ratio 0.905 < 1 (the headline improvement does not hold inside this complexity stratum)` |
| pos-compliant | candidate 桶 n = 2×baseline 桶 n（`windowHours=72`；70 bucketed + 1 unbucketed = 71 landed，三轴同） | 0 | `{"matched":true,"axes":{"changedLines":{"matchedRatio":2,…},"touches":{"matchedRatio":2,…},"testTier":{"matchedRatio":2,…}}}` |
| neg1 覆盖不对账 | `coverage.touches.candidate.unbucketed=0` | 1 | `complexity.matched.coverage.touches.candidate does not reconcile with landedTasks: 70 bucketed + 0 unbucketed != 71` |
| neg2 分层内倒退 | candidate `changedLines >200` n=6（该轴桶和保持 70） | 1 | `matched changedLines/>200: candidate 0.0833 landed/h vs baseline 0.3611 landed/h => ratio 0.231 < 1` |
| neg3 臂未评估 | `candidate.evaluated=false` | 1 | `candidate.evaluated=false (a not-evaluated arm must not read as a complexity-matched pass)` |
| neg4 事后调桶 | candidate touches `>8` 改名 `9-99` | 1 | `candidate touches omits declared bucket >8 \| candidate touches carries undeclared bucket 9-99` |
| neg5 块未评估 | `complexity.matched.evaluated=false` | 1 | `complexity.matched.evaluated=false (not-evaluated must not read as a pass)` |
| neg6 载体缺失 | 空 `.quay/` | 1 | `unreadable throughput carrier: ENOENT: no such file or directory, open '.quay/throughput-ab.json'` |

⚠️ **与立案时（candidate landed=51、该层比 1.297）不同，`pos-literal` 现在 exit 1**：这不是判据缺陷，而是
Resolution 已披露的同一实质发现——candidate 增长到 landed=66 后 `touches >8` 层比 0.905<1。因此本轮
「合规形态 exit 0」由 **pos-compliant** 臂承担（判据能取真并打印三轴 `matchedRatio`），而「不随聚合提升变绿」
由 pos-literal 与 neg2 共同证明；六个负控各有互不相同的失败文本（硬规则 3b：未评估/未对账/分层倒退不同形）。
⛔ 未改阈值、未删分层、未改口径；`touches >8` 的红是生产载体的真实读数，留给 producer 任务/人处理。

**AC4** — 在立案树 `3a61eaf96`（2026-12-12 17:37:52）上复现（`git grep`）：
```
$ git grep -l 'complexity\.matched' 3a61eaf96 -- 'tasks/*.md'
3a61eaf96:tasks/gap-goal918-complexity-matched-main-metric.md      <- 只有本任务自身；排除自身后 in-flight = 0
$ git grep -l '匹配复杂度' 3a61eaf96 -- 'tasks/*.md'               <- 13 个文件命中；其中 in-flight 只有：
  tasks/gap-goal918-complexity-matched-main-metric.md [needs-human] <- 本任务自身
  tasks/gap-goal918-guardrails-not-read-by-any-ac.md  [ready]       <- 第 23 行是它对 goal 正文整段的逐字引用
```
⇒ 排除自身后「在飞=1，且该命中是 guardrails 对 goal 正文的逐字引用」，与立案读数一致。

立案时四个相关任务的状态（读 `git show 3a61eaf96:tasks/<id>.md` 的 `status:` 行）与当前状态：

| 任务 | 立案时 | 现在（develop） |
|---|---|---|
| `gap-goal918-guardrails-not-read-by-any-ac` | `ready` | `done`（17:43 driver 机械 fan-in） |
| `gap-goal918-point-estimate-threshold-not-read-by-any-ac` | `needs-human` | `ready` |
| `gap-goal918-throughput-ab-carrier-freshness-refresh` | `ready` | `done`（17:41 driver 机械 fan-in） |
| `gap-meta-call-ac-972-gitignored-quay-config-yml` | `needs-human` | `needs-human` |

⇒ 立案时的「在飞=1」今天变成「排除自身后 0」，成因是两个 `ready` 兄弟在立案后落地，不是重复立案消失。
当前 `grep -rl 'complexity.matched' tasks/*.md` 的唯一命中仍是本任务自身。

**AC5** — `git status --porcelain goals/` 在主检出与 worktree 均为空；本任务落地内容只有
`tasks/gap-goal918-complexity-matched-main-metric.md`（AC1–AC5 勾选 + 本节），无源码/测试/`goals/` 改动。