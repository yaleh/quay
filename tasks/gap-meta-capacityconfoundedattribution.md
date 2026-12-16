---
id: gap-meta-capacityconfoundedattribution
title: A/B 载体声明产能不可比却仍发布吞吐效应：混淆归因未被禁止（AC-983 复红）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-983
---
## Finding

**红的是什么（2026-12-16 直跑主检出 `.quay/throughput-ab.json`，`generatedAt=2026-12-16T08:18:06.940Z`，`producerBinding.producerSha=a070d64ff83e3a5387e46040122acb90772a98b9` 与 `git hash-object plugin/scripts/throughput-ab.ts` 的当前值一致 ⇒ 不是生产者漂移，是载体本身的缺陷）**

AC-983 的记录判据在本轮给出 exit 1：

```
carrier attributes a throughput effect to the change while declaring the arms not capacity-comparable
(slotHours ratio 1.062) => the effect is confounded, not measured
EXIT=1
```

同一个载体里，两半读数互相矛盾：

- `effectiveCapacity.evaluated = true`、`verdict = "not-comparable"`：`axes.slotParity = false`（`capacityPerHour` 基线 5 vs 候选 4.3782296125136755 ⇒ 比 0.875646，`|比−1| = 0.124354 > 0.1` 目标自身显著性门），原因是候选臂窗口 87.2910661111111h 里 `downtimeHours = 10.855`（driver 确实停过；`psiBandParity = true`，两臂同档 GO，所以不是主机压力差）；
- 但同一载体照旧发布效应：`bootstrap.pointEstimate = -0.44260654079032347`、`bootstrap.ciLow = -0.814464801062883`、`complexity.relativeImprovement = -0.2747213201264987`、`complexity.pointEstimate = -0.44260654079032347`。

⇒ 载体一边说「这两臂的产能不可比」，一边把 −27.5% 当「改动带来的效应」发布。这正是 AC-983 的 origin 点名要防的混淆：GOAL-919 的处置分支（延长窗口 / 重冻基线 / 判未达成）恰好取决于「候选臂是不是被产能饿着」，而产能掉 12.4% 的窗口里的 −27.5%，在载体上没有与「改动导致」区分开的任何标记。

### 为什么先前的修复没兜住（`done` 不等于判据现在为真）

`tasks/gap-meta-effectivecapacity.md`（`done`，`goal_ac: AC-983`）把**申报的一半**做完了：`buildEffectiveCapacity` + 载体上的 `effectiveCapacity` 块 + `slotHoursRatio` + `verdict`。它没做的正是**禁止归因的那一半**：

- `plugin/scripts/throughput-ab.ts:240` 的注释自己写着规矩——「`not-comparable` is a real answer, not a failure: AC-983 then forbids attributing a throughput difference to the change, which is exactly what "confounded" means.」——**注释是规格，代码从未实现它**：`grep -n effectiveCapacity plugin/scripts/throughput-ab.ts` 的全部落点是 类型声明(`:3761`) / 构建(`:3897`) / 发布(`:4129`) / 报告(`:4417`)，**没有任何一处读取 `verdict` 去决定要不要发布效应**；`:4143` 与 `:4147` 把 `bootstrap` 与 `complexity.pointEstimate/relativeImprovement` 原样摊进载体。
- 那个任务自己的 AC 判据只验到「块在、数值可加、比率自洽、verdict ∈ {comparable, not-comparable}」就结束，**没有 AC-983 记录里的 confound 子句**；而它落地当天（2026-12-14）两臂恰好 `capacityPerHourRatio = 1.000`（`comparable`），所以连 AC-983 的完整判据也是绿的。
- 2026-12-16 候选臂出现 10.855h 停机 ⇒ verdict 翻成 `not-comparable` ⇒ 从未实现的规矩第一次被踩中。测试同样没兜住：`plugin/test/throughput-ab.test.mjs:2032` 的 (c4) 已经用真实停机 fixture 断言了 `verdict === "not-comparable"`，但**没有一行断言发布出去的归因**，所以套件在缺陷在场时是全绿的。

⛔ 本任务不加新机制、不改判据文本：要补的是 `buildCarrier` 在发布处那道**已写在注释里的闸**。

### 门槛怎么落（三条硬约束，本轮逐条实测过，⛔ 不要重新发明）

1. **效应字段必须「缺席」（`delete`/不写该键），⛔ 不是设成 `null`。** `null` 会立刻把另外两条判据打红：
   - AC-974 的 claim 对账循环是 `if(v===undefined)continue;` + `if(!num(v))ne.push(...)`——**缺席＝无从对账（跳过）**，而 `null＝不是数字 ⇒ not-evaluated(exit 3)`；`JSON.parse` 出来缺席就是 `undefined`，所以只有省略键这一条路。
   - AC-982（`achieved`，本轮实跑 `{"checked":4,"ok":true}` exit 0）要求 AC-968/973/974/975 在 producerBinding **匹配**的载体上 **不得** exit 3；`relativeImprovement:null` ⇒ AC-974 exit 3 ⇒ AC-982 翻红。省略键则 AC-974 跳过该 claim、按两臂自算 −27.5% 判 exit 1（与今天一致）。
2. **`bootstrap.ciLow` 必须保持数值。** AC-968 与 AC-981 都读它（`num(s.ciLow)`）；AC-981 还用它在 `goalOutcome` 上判 `verdict`。AC-983 只点名 `bootstrap.pointEstimate` / `complexity.relativeImprovement`，⛔ 不要把 ciLow/ciHigh 一起拿掉。
3. **「read 不到产能」不得伪装成「已按混淆处理」。** `effectiveCapacity.evaluated !== true` 的载体，AC-983 在 `ne.length` 处就 exit 3，永远走不到 confound 子句；这时 `attribution.withheld` 必须是 `false` 且 `reason` 点名 `capacity-not-evaluated`。⛔ 不靠「只要读不到产能就把效应删掉」伪造 pass（硬规则 3b：读不懂 ≠ 合格）。

同时按硬规则 3b 反向补齐：withheld 必须是**显式发布**的（`effectiveCapacity.attribution` 无条件存在，`withheld:false` 时也在），否则「效应缺席」与「载体写在这次改动之前、根本没这个字段」无法区分，下一轮判据就会把后者读成前者。被抑制的原始读数搬进 `attribution.raw` 保留（测量不丢，只是不再当归因发布）。

### 落点（已有机制，单点修）

- `plugin/scripts/throughput-ab.ts:3897` 之后算出 `capacityConfounded = effectiveCapacity.evaluated === true && effectiveCapacity.verdict === "not-comparable"`；
- `:4129` / `:4143` / `:4147` 的发布处按它决定**省略** `bootstrap.pointEstimate`、`complexity.pointEstimate`、`complexity.relativeImprovement`，并在 `effectiveCapacity` 上发布 `attribution`；
- `:4417` 的人类可读摘要同时要说出「attribution withheld (capacity not comparable)」，⛔ 不让报告面照旧打印一个没有归因的效应百分比；
- `buildGoalOutcome`（`:2927`）在混淆时**不得**给出 `verdict: "achieved"`（否则同一缺陷上一层重演：goal 级结论拿一个被自己判为不可比的效应宣布达成），并在同一 block 里点名 `capacityConfounded`。AC-981/AC-986/AC-987/AC-988 的判据改后必须仍绿。

### 去重与粒度

<!-- dedup-ref -->
`tasks/gap-meta-effectivecapacity.md`[done] 持有 `goal_ac: AC-983`，但它是上面说的「申报的一半」，判据现在为假 ⇒ 按 regressed-criterion 规则立新任务而不是停在「重复」。`grep -rn "^goal_ac: AC-983" tasks/*.md` 只命中这一个 done 文件，**没有 todo/ready/needs-human 的认领者** ⇒ 不是重复立案，是缺执行者。粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --json` 给出 `peers: []` / `mentions: []`（该文件 `nLanded = 15`、`medianExecutions = 1`）⇒ 无合并候选，保持独立。

### 实施（2026-12-16，本任务落地）

闸只有一处判定，两个发布面都读它，⛔ 没有第二套产能判定：

- `buildCapacityAttribution(effectiveCapacity, {pointEstimate, relativeImprovement})`（新纯函数，`plugin/scripts/throughput-ab.ts`）返回 `{withheld, reason, raw}`；三态由 `CAPACITY_ATTRIBUTION_REASON` 的三个具名 token 承载（`capacity-comparable` / `capacity-not-comparable` / `capacity-not-evaluated`）。
- `buildCarrier` 用 `publishedBootstrap`（`delete pointEstimate`）+ `complexity` 的条件展开省略三个效应键；`effectiveCapacity: {...effectiveCapacity, attribution}` 无条件发布。
- `buildGoalOutcome` 新增 `capacityConfounded`（选项 + block + `inputs`）：它是 `exitConditionMet` 的**一个合取项**（⛔ 不是算完再改写），混淆时 verdict 走 `continue` 并具名 `not capacity-comparable`。
- CLI 摘要新增 `attribution=WITHHELD (...)` / `attribution=published ...`。
- `EffectiveCapacityBlock` 拆成 `EffectiveCapacityBase`（builder 的产出）+ `attribution`（发布物），`CarrierDoc.bootstrap` 类型改为 `PublishedBootstrap`（`pointEstimate?`），`complexity.pointEstimate`/`relativeImprovement` 改为可选。

## AC

- [x] ① 在任务 worktree 里用**盘上**的 producer 重产载体后，AC-983 的**记录判据**（从 goal store 读出、⛔ 不手抄）实跑 exit 0：`mkdir -p .quay && node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out .quay/throughput-ab.json --carriers-root /data/home/yale/work/quay >/dev/null && node -e "const cp=require('child_process');const g=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-983','--json','--root',process.cwd()],{encoding:'utf8'}));const r=cp.spawnSync('bash',['-c',g.criterion],{cwd:process.cwd(),encoding:'utf8'});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exit(r.status===null?1:r.status)"` ⇒ 输出里 `verdict:"not-comparable"` 且无 confound 报错。（若 worktree 的候选臂恰无可读窗口，用 `--now <ISO>` 固定读数时刻重产并在 evidence 写明，⛔ 不得改判据。）
- [x] ② 负臂（判据能取假，不是把 checked 删掉）：在 ① 的载体上只把效应重新塞回去，判据必须 exit 1：`node -e "const fs=require('fs'),cp=require('child_process');const d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'));if(d.effectiveCapacity.verdict!=='not-comparable'){console.error('need a not-comparable carrier');process.exit(2)}d.bootstrap=Object.assign({},d.bootstrap,{pointEstimate:-0.05});const dir=fs.mkdtempSync('/tmp/ac983-neg-');fs.mkdirSync(dir+'/.quay');fs.writeFileSync(dir+'/.quay/throughput-ab.json',JSON.stringify(d));const g=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-983','--json','--root',process.cwd()],{encoding:'utf8'}));const r=cp.spawnSync('bash',['-c',g.criterion],{cwd:dir,encoding:'utf8'});fs.rmSync(dir,{recursive:true,force:true});console.error('control exit='+r.status+' '+(r.stderr||'').trim().slice(0,300));process.exit(r.status===1?0:1)"` ⇒ 打印 `control exit=1` 且 stderr 含 `attributes a throughput effect`。
- [x] ③ 载体形状：混淆时三个效应键**缺席**（不是 null）、`attribution` 显式发布且原始读数保留、`ciLow` 仍是数值：`node -e "const fs=require('fs');const d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'));const num=v=>typeof v==='number'&&Number.isFinite(v);const b=d.bootstrap||{},c=d.complexity||{},a=(d.effectiveCapacity||{}).attribution;const bad=[];if(!a||typeof a!=='object')bad.push('effectiveCapacity.attribution missing');else{if(a.withheld!==true)bad.push('attribution.withheld='+JSON.stringify(a.withheld));if(typeof a.reason!=='string'||a.reason.trim().length<8)bad.push('attribution.reason too short: '+JSON.stringify(a.reason));if(!num((a.raw||{}).pointEstimate))bad.push('attribution.raw.pointEstimate not preserved')}if('pointEstimate' in b)bad.push('bootstrap.pointEstimate is still PUBLISHED (omit the key, do not set null)');if('pointEstimate' in c)bad.push('complexity.pointEstimate is still PUBLISHED');if('relativeImprovement' in c)bad.push('complexity.relativeImprovement is still PUBLISHED');if(!num(b.ciLow))bad.push('bootstrap.ciLow must stay numeric (AC-968/AC-981 read it)');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({withheld:a.withheld,reason:a.reason,ciLow:b.ciLow}))"` ⇒ exit 0。
- [x] ④ 单元测试层把两臂都钉住（正臂 + 反空转，⛔ 不是一刀切删字段）：`node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const lines=s.split(String.fromCharCode(10));const sub=lines.filter(l=>l.indexOf('# Subtest: ')===0).map(l=>l.slice(11));const need=['capacity attribution withheld when the arms are not comparable','capacity attribution published when the arms are comparable'];const miss=need.filter(n=>!sub.some(x=>x.indexOf(n)>=0));const fl=lines.find(l=>l.indexOf('# fail ')===0);const f=fl?fl.split(' ').pop().trim():null;if(miss.length){console.error('missing named subtests: '+miss.join(' | '));process.exit(1)}if(f===null||+f!==0){console.error('fail='+f+' (subtests seen: '+sub.length+')');process.exit(1)}console.log('named=2 subtests='+sub.length+' fail=0')})" ` ⇒ 两个具名用例都在输出里（⛔ 不要用 `--test-name-pattern` 数 `# pass`：实测它对匹配/不匹配的 pattern 都报 `# tests 1 / # pass 1`，是个恒真的读数，硬规则 4），且 `# fail 0`；混淆臂那个用例必须断言三个效应键 **在 JSON 往返后仍缺席**（`!('pointEstimate' in JSON.parse(JSON.stringify(c.bootstrap)))`），comparable fixture 必须断言两者都是有限数值。

## DoD

- [x] ①－④ 全部实跑通过，且 ②（负臂）与 ④（正臂 + 反空转）合起来证明「效应声明是被 `effectiveCapacity.verdict` 抑制的」：⛔ 不是把判据删掉、也不是把 `pointEstimate` 无条件移除后靠测试变宽蒙过去。
- [x] 改的是已有机制 `throughput-ab.ts#buildCarrier`（复用 `buildEffectiveCapacity` 的既有产物 + 既有的 `GOAL918_EXIT_THRESHOLD` 口径），⛔ 不新建第二套产能判定/第二个载体；`plugin/test/throughput-ab.test.mjs` 既有断言只补强不弱化（c1 healthy 臂仍须发布效应，c4 outage 臂不发布）。
- [x] 三种状态互不伪装，逐种在 evidence 里贴读数：`comparable` ⇒ 效应照常发布、`withheld:false`；`not-comparable` ⇒ 效应键缺席、`withheld:true` + 具名 reason + `raw` 保留；`effectiveCapacity.evaluated:false` ⇒ 效应**照常**发布、`withheld:false`、reason 点名 `capacity-not-evaluated`（判据在更早处 exit 3，⛔ 不拿删除当兜底）。
- [x] 人类可读摘要与 `goalOutcome` 同口径：摘要说出 attribution withheld；混淆时 `goalOutcome` 不得给 `verdict:"achieved"` 且点名 `capacityConfounded`。同口径的跨判据非回归按「改动前 vs 改动后」比对而不是一律要绿：在改代码前先在 ① 的载体上跑一次 AC-981 / AC-986 / AC-987 / AC-988，记下各自 exit 码，改完再跑一次逐条比对，⛔ 不把环境本来就红的那条算成本次回归（AC-981 读 `bootstrap.ciLow`，本次改动不允许把它从「非 3」变成 3）。

## Evidence（2026-12-16，worktree `/data/home/yale/work/quay-worktrees/gap-meta-capacityconfoundedattribution`，branch `task/gap-meta-capacityconfoundedattribution`）

载体：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out .quay/throughput-ab.json --carriers-root /data/home/yale/work/quay`（盘上 producer，`--carriers-root` 指向持有 loop 的主检出）。读数时刻 `candidate.windowEnd=2026-12-16T09:40Z` 附近，候选臂 `downtimeHours=10.855`、`capacityPerHour` 比 0.8777、`slotHoursRatio≈1.08`。

**① 正臂**：判据从 goal store 读出后实跑 `EXIT=0`，`{"verdict":"not-comparable","slotHoursRatio":1.082,...}`，`axes={slotParity:false, psiBandParity:true}`，无 confound 报错。

**② 负臂**：只把 `bootstrap.pointEstimate=-0.05` 塞回去 ⇒ `control exit=1 carrier attributes a throughput effect to the change while declaring the arms not capacity-comparable (slotHours ratio 1.082) => the effect is confounded, not measured`（判据取假，不是把 checked 删掉）。

**③ 载体形状**：`{"withheld":true,"reason":"capacity-not-comparable: the two arms are not capacity-comparable (capacityPerHour candidate/baseline = 0.8777387338627284 vs 1, |ratio−1| > 0.1; slotHours ratio = 1.082364915123457, slotParity=false, psiBandParity=true), …","ciLow":-0.7719734402282985}` ⇒ exit 0；`bootstrap.pointEstimate` / `complexity.pointEstimate` / `complexity.relativeImprovement` 三个键 `in` 为 false（省略，⛔ 非 null）；`attribution.raw.pointEstimate` 保留数值。

**④ 单元测试**：`named=2 subtests=70 fail=0`；新增三个具名用例 + c1/c4 补强（c1 断言 comparable 臂照常发布，c4 断言 outage 臂省略键）。`scripts/test.sh --for-task … --allow-thin` 整轮 exit 0（该文件的 70 项全绿）。

**DoD ③ 三态读数（逐种实跑，⛔ 不互相伪装）**

- `comparable`：`withheld=false`、`reason=null`、`raw=null`；`bootstrap.pointEstimate` 与 `complexity.relativeImprovement` 均为有限数值（单元用例 + c1）。
- `not-comparable`（本任务的真实载体）：`withheld=true`、`reason` 以 `capacity-not-comparable` 开头、`raw` 保留、三个效应键缺席。
- `evaluated:false`：用 `--carriers-root /tmp/ac983-empty-carriers`（空目录）实产 ⇒ `effectiveCapacity.reason="capacity-carrier-missing"`、`attribution={"withheld":false,"reason":"capacity-not-evaluated: …","raw":null}`、`bootstrap.pointEstimate` 与 `complexity.relativeImprovement` 照常发布、`goalOutcome.capacityConfounded=false`、`goalOutcome.verdict="not-achieved"`。

**非回归（同一判据、同一载体环境，改动前 → 改动后，逐条实跑 exit 码）**

- AC-981 `0 → 0`（`ciLow` 仍为数值；verdict 由 `not-achieved` 变为 `continue`，判据仍 exit 0）
- AC-986 `3 → 3`（worktree 无 guardrail 载体 ⇒ `guardrails.evaluated=false`，环境本身 not-evaluated，与本 diff 无关）
- AC-987 `3 → 3`（同上：`contradictedAchieved=null` 因其候选判据自己 exit 3）
- AC-988 `1 → 1`（`goal-outcome-disposition` 记录尚未产生 ⇒ 环境本身红；改后只是消息里的 verdict 从 `not-achieved` 变成 `continue`）
- AC-974 `1 → 1`（省略键后该 claim 被 `v===undefined` 跳过，按两臂自算 `-25.6% < +10%` 判 exit 1；⛔ 没有变成 exit 3）
- AC-968 `1 → 1`（`ciLow<0`）
- AC-982 `1 → 1`（AC-973 因 guardrail 载体缺失 exit 3 ⇒ 环境本身红；改动前后同一因同一码）

## Dark axis (ADR-007)

- L_D phase-declare: docLines=0 codeLines=329 ratio=0 verdict=PASS flagged=false（`node --experimental-strip-types plugin/scripts/phase-declare.ts --ld-reading --numstat-file <git diff --numstat develop...HEAD> --json`，exit 0；2 个代码文件：throughput-ab.ts +177/−14、throughput-ab.test.mjs +138/−0）
- L_G 该轴仍暗,理由:本次改动只在 `plugin/scripts/throughput-ab.ts` 内新增一个纯函数并加一个合取项，未增删任何 import 边、未跨包边界、未再造抽象，故无新的重复/上帝包读数可测（`detect_duplicates`/`god_packages` 的复跑只会给出与上一轮相同的存量读数，不是本 diff 的对象）

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- tasks/gap-meta-capacityconfoundedattribution.md
