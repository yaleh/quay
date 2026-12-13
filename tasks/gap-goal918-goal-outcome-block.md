---
id: gap-goal918-goal-outcome-block
title: throughput-ab 生产者必须在主指标完整评估后输出 goal 级处置块 goalOutcome（verdict + notMet
  点名每个仍 active 的 GOAL-918 AC）
status: ready
labels:
  - gap
  - goal-sufficiency
  - performance
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-981
---
## Proposal

**这是机制缺口，不是判据口径问题。** AC-981（`goals/AC-981-*.md`，status `active`）要求 `.quay/throughput-ab.json` 在 `candidate.evaluated === true` 且 `bootstrap.ciLow` 为数值时，顶层必须带一个 `goalOutcome` 块：`evaluated: true`、`verdict ∈ {achieved, continue, not-achieved}`、`notMet` 点名每一条仍 `status: active` 的 GOAL-918 AC。今天这个块没有任何生产者：`plugin/scripts/throughput-ab.ts#buildCarrier` 产出 AC-968/973/975/976 依赖的全部块，唯独不产出 goal 级结论。

### 一、立案轮读数（2026-12-13，主检出，直接量）

1. **生产载体没有 `goalOutcome`。** `node -e "console.log(Object.keys(require('./.quay/throughput-ab.json')))"` 逐字：

   ```
   ["schema","version","generatedAt","readAt","evaluated","reason","detail","reasons","goal","goalAc","producer","producerCommand","producerBinding","root","method","inputs","baseline","candidate","changeAnchor","bootstrap","guardrails","experiments","complexity"]
   ```

2. **AC-981 的判据实跑 fail。** `node packages/quay/bin/quay.js goal gate AC-981 --root . --dry-run --json` ⇒ `"verdict": "fail"`，reason 逐字：

   ```
   acceptance failed (exit 1) — GOAL-918 has no goal-level outcome while its main metric is fully evaluated (ciLow=-1.5389533741815222) and 5 ACs are still active: per-experiment dispositions exist (AC-976) but the goal-level one does not, so failing ACs can persist with no recorded conclusion
   ```

3. **仍 active 的 GOAL-918 AC = 5 条**（机械枚举 `goals/AC-*.md` 的 `goal` / `status` 字段）：AC-968、AC-973、AC-974、AC-975、AC-981。

4. **判据的执行机制可复用，但它的退出码不是判据。** `quay goal gate <id> --root <dir> --dry-run --json` 在非 git 的临时根上也能跑通（本轮在 `/tmp/ac981-probe`（`goals/` 与 `.quay/throughput-ab.json` 的只读副本）上实跑，得到同一条 fail reason）。⛔ 它**无论 verdict 是 pass 还是 fail 都 exit 0**，判据在 JSON 的 `verdict` 字段上；把退出码当判据就是假绿。

5. **唯一生产者 / 唯一刷新路径已经存在。** routine `throughput-ab-refresh`（`plugin/scripts/throughput-ab-refresh-routine.ts:683`）以 `--root <root> --out <root>/.quay/throughput-ab.json --no-write --json` 调 `plugin/scripts/throughput-ab.ts`。⇒ 扩写这一个 producer，⛔ 不新建第二个 producer、第二个载体或第二条 AC。

### 二、要实现的形状（只要求判据读得到，不要求逐字照抄字段名）

`goalOutcome` 块（顶层，与 `experiments` 并列）：

```json
"goalOutcome": {
  "evaluated": true,
  "verdict": "not-achieved",
  "notMet": ["AC-968", "AC-973", "AC-974", "AC-975", "AC-981"],
  "reason": "relative improvement -70.12%, bootstrap 95% CI [-95.5%, -37.2%] lies entirely below the +10% exit condition; 5 ACs remain active: AC-968, AC-973, AC-974, AC-975, AC-981",
  "inputs": {
    "ciLow": -1.5389533741815222,
    "ciHigh": -0.6,
    "relativeImprovement": -0.7011938772956466,
    "relativeCiHigh": -0.37,
    "exitThreshold": 0.1,
    "exitConditionMet": false,
    "guardrailsEvaluated": true,
    "guardrailBreaches": []
  }
}
```

（`inputs` 里的数值是形状示意；实现必须写出**当次 build 的真实读数**，⛔ 不得照抄这段示例。）

### 三、派生规则（必须写进 carrier 的 `method.goalOutcome.rule`，⛔ 与实现不得分叉）

- **`notMet` 是读数，不是声明**：每次 build 时从 `goals/*.md` 的 frontmatter 现读 `{goal: GOAL-918, status: active}` 的 `id` 集合（排序）。⛔ 不写死、不沿用上一份载体、不从任务 store 猜。AC-981 自身仍 `active` 时必须出现在其中。YAML 解析复用 `gate-script-base.readFrontmatter`（共享解析器，⛔ 不写第二份）。
- **`evaluated` 只有三态，未评估与合格不同形（硬规则 3b）**：
  - `goals/` 目录读不到 ⇒ `evaluated:false` + 具名 reason + `notMet:null`（`null` ≠ `[]`：`[]` 会被读成「没有 active AC」）；
  - 主指标（baseline / candidate / bootstrap）未完整评估 ⇒ `evaluated:false` + 具名 reason + `verdict:null`；
  - ⛔ `evaluated:true` 且 `verdict:null` 的混合态不得出现。
- **`verdict`（仅当 `evaluated:true`）**：
  - `achieved` iff 退出条件成立（`bootstrap.evaluated && ciLow > 0 && relativeImprovement >= 0.10 && guardrails.evaluated && guardrailBreaches 为空`）**且** `notMet.length === 0`。⛔ 还有 active AC 时不得写 achieved（与自己的 `notMet` 自相矛盾）。
  - `not-achieved` iff 退出条件不成立，且相对提升的 bootstrap 95% CI **整段低于 +10% 退出阈值**（`relativeCiHigh < 0.10`，其中 `relativeCiHigh = bootstrap.ciHigh / baseline.acceptedLandedTasksPerHour`，与 AC-974 的 `rel = (candidate.rate - baseline.rate) / baseline.rate` 同一口径）⇒ reason 逐字引用点估计 / CI 上下界 / 阈值的读数。
  - `continue` 其余情形（CI 跨过阈值、比率不可算、退出条件成立但仍有 active AC）⇒ reason 逐字引用读数与未达标的 AC id。
- 每个 verdict 都带非空 `reason`（≥8 个非空白字符，读数派生，⛔ 不是常量句子）。
- 这条规则写在 `method.goalOutcome` 里，与 `method.experiments` 同一手法：判据与实现不一致时必须能一眼看出是哪一侧漂移。

### 四、查重与粒度（立案轮）

<!-- dedup-ref -->
机制查重：`grep -rln "goalOutcome" tasks/ goals/` 只命中 AC-981 自己的 goal 记录；`grep -rl "goal_ac: AC-981" tasks/` 命中 0；在飞任务共 2 条，提到 `goalOutcome` / `goal 级处置` / `throughput-ab.json` 的均为 0。既有相邻任务（`gap-meta-throughput-ab` 实现 AC-976 的 `experiments` 块；`gap-goal918-maintain-disposition-not-read-by-any-ac` 是其提案）只覆盖逐实验处置，不产出 goal 级结论；本任务**扩写同一个 producer 的新块**，不是它们的重复或替代。

粒度：`task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --json` ⇒ `peers: []`、`mentions: []`，无 Touches 重叠的在飞任务 ⇒ 独立立案。

## AC

- [x] AC1 生产者输出的是**现读**的 goalOutcome：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac981-doc.json --no-write --json 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const d=JSON.parse(s);const fs=require('fs');const o=d.goalOutcome;const bad=[];if(!o||typeof o!=='object')bad.push('no goalOutcome block');else{if(o.evaluated!==true)bad.push('goalOutcome.evaluated='+JSON.stringify(o.evaluated));if(['achieved','continue','not-achieved'].indexOf(o.verdict)<0)bad.push('verdict='+JSON.stringify(o.verdict));if(typeof o.reason!=='string'||o.reason.replace(/\s/g,'').length<8)bad.push('reason is not substantive');const f=(t,k)=>{for(const l of t.split(String.fromCharCode(10))){if(l.startsWith(k+': '))return l.slice(k.length+2).trim()}return null};const active=fs.readdirSync('goals').filter(n=>n.startsWith('AC-')&&n.endsWith('.md')).map(n=>fs.readFileSync('goals/'+n,'utf8')).filter(t=>f(t,'goal')==='GOAL-918'&&f(t,'status')==='active').map(t=>f(t,'id')).filter(Boolean).sort();const named=Array.isArray(o.notMet)?o.notMet.slice().sort():null;if(!named)bad.push('notMet is not an array');else if(JSON.stringify(named)!==JSON.stringify(active))bad.push('notMet='+JSON.stringify(named)+' != active='+JSON.stringify(active));if(typeof (o.inputs||{}).ciLow!=='number')bad.push('inputs.ciLow is not numeric');const rule=(d.method||{}).goalOutcome;if(!rule||typeof rule.rule!=='string'||rule.rule.trim().length<40)bad.push('method.goalOutcome.rule missing')}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({verdict:o.verdict,notMet:o.notMet,reason:o.reason}))})"` ⇒ exit 0 并打印 `{verdict, notMet, reason}`；`notMet` 与独立解析 `goals/*.md` 得到的 active 集合逐项相等（含 AC-981）。
- [x] AC2 **真实的 AC-981 判据**在真实 producer 写出的载体上 pass：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out .quay/throughput-ab.json && node packages/quay/bin/quay.js goal gate AC-981 --root . --dry-run --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const d=JSON.parse(s);if(d.verdict!=='pass'){console.error('verdict='+d.verdict+' — '+d.reason);process.exit(1)}console.log('AC-981 verdict=pass')})"` ⇒ 打印 `AC-981 verdict=pass`。载体必须由真实 producer 从 worktree 的真实 `goals/` 与真实 git 历史生成，⛔ 不是手写 JSON、⛔ 不是只补一个块的 fixture（硬规则 4 推论三）。
- [x] AC3 三态与派生规则的单元臂：`node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"` 打印 `# fail 0`；测试文件含 (g1)–(g7) 七臂：(g1) 真实 root ⇒ `evaluated:true` 且 `notMet` 与枚举集合相等；(g2) 无 active AC + 退出条件成立 + guardrails ok ⇒ `achieved`；(g3) 退出条件成立但仍有 active AC ⇒ `continue`（⛔ 不得 `achieved`）；(g4) `relativeCiHigh < 0.10` ⇒ `not-achieved` + 实质 reason；(g5) `goals/` 读不到 ⇒ `evaluated:false` + 具名 reason + `notMet:null`；(g6) 主指标未评估 ⇒ `evaluated:false` + `verdict:null`（⛔ 不得 `evaluated:true`）；(g7) 新激活一条 GOAL-918 AC 后 `notMet` 自动包含它（⛔ 常量列表会红）。
- [x] AC4 实现能取假（不是恒量）：`cp plugin/scripts/throughput-ab.ts /tmp/ac981-producer.bak`，把 verdict 派生改成常量 `'continue'` ⇒ `node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs 2>&1 | grep -E "^# fail"` 打印 `# fail 2` 或更多（至少 (g2)/(g4) 红）；`cp /tmp/ac981-producer.bak plugin/scripts/throughput-ab.ts` 后再跑 ⇒ `# fail 0`。两个读数都贴进 Verification。

## DoD

- [x] AC1–AC4 全部通过，命令与原始输出逐字贴进本任务 §Verification；AC2 的载体由真实 producer 从真实 `goals/` 生成。
- [x] `bash scripts/test.sh --for-task gap-goal918-goal-outcome-block --allow-thin` 绿（首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑 `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist` 三条再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-goal918-goal-outcome-block --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] （待外部）合入 develop 且主检出同步后，`throughput-ab-refresh` 例程把 `goalOutcome` 写进主检出的 `.quay/throughput-ab.json`。可复跑的 unpark 检查（期望 `hasGoalOutcome:true` 且 `quay goal gate AC-981 --root . --json` 的 `verdict=pass`）：`node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));console.log(JSON.stringify({hasGoalOutcome:!!d.goalOutcome,verdict:d.goalOutcome&&d.goalOutcome.verdict,notMet:d.goalOutcome&&d.goalOutcome.notMet}))"`。（待外部）

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- tasks/gap-goal918-goal-outcome-block.md

## Dark Axis

该轴仍暗，理由：本改动只在既有生产者里新增一段只读的 `goals/*.md` frontmatter 读数，不新增模块间 import 边、不新增包依赖、不改任何生产默认与并发/资源行为，L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。

## Evidence（立案轮读数，2026-12-13）

```
# 1) 生产载体顶层键（无 goalOutcome）
$ node -e "console.log(Object.keys(require('./.quay/throughput-ab.json')))"
["schema","version","generatedAt","readAt","evaluated","reason","detail","reasons","goal","goalAc","producer","producerCommand","producerBinding","root","method","inputs","baseline","candidate","changeAnchor","bootstrap","guardrails","experiments","complexity"]

# 2) AC-981 判据实跑（goal gate 的 verdict 字段，不是退出码）
$ node packages/quay/bin/quay.js goal gate AC-981 --root . --dry-run --json | jq -r .verdict
fail
reason: acceptance failed (exit 1) — GOAL-918 has no goal-level outcome while its main metric is fully evaluated (ciLow=-1.5389533741815222) and 5 ACs are still active: per-experiment dispositions exist (AC-976) but the goal-level one does not, so failing ACs can persist with no recorded conclusion

# 3) 仍 active 的 GOAL-918 AC
AC-968 active
AC-973 active
AC-974 active
AC-975 active
AC-981 active

# 4) 判据机制可在任意 root 上执行（非 git 临时根，只读副本）
$ node packages/quay/bin/quay.js goal gate AC-981 --root /tmp/ac981-probe --dry-run --json
{"id":"AC-981","verdict":"fail", ...同一条 reason...}
（exit=0 —— 退出码不是判据）

# 5) 查重与粒度
in-flight total: 2
mentioning goalOutcome: 0
mentioning throughput-ab.json: 0
tasks declaring goal_ac: AC-981: 0
task-granularity-advice --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --json
=> {"peers":[],"mentions":[]}
```

## Verification（执行轮读数，2026-12-13，worktree `/home/yale/work/quay-worktrees/gap-goal918-goal-outcome-block`）

实现（Touches 内两个文件）：`buildCarrier` 新增顶层 `goalOutcome`；`notMet` 由 `readGoalAcFactsSync` 每次 build 现读 `goals/AC-*.md`（解析走共享 `gate-script-base.readFrontmatter`）；`verdict` 三态派生；规则逐字写进 `method.goalOutcome`。

### AC1 — 现读的 goalOutcome（exit 0）

```
$ node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac981-doc.json --no-write --json 2>/dev/null | node -e "…（AC1 谓词原文）…"
{"verdict":"not-achieved","notMet":["AC-968","AC-973","AC-974","AC-975","AC-981"],"reason":"relative improvement -63.00%, bootstrap 95% CI [-89.82%, -35.65%] lies entirely below the +10% exit condition; 5 ACs remain active: AC-968, AC-973, AC-974, AC-975, AC-981"}
ac1_exit=0
```

`notMet` 与独立解析 `goals/*.md` 得到的 active 集合逐项相等（谓词内部的 `JSON.stringify(named)!==JSON.stringify(active)` 分支未触发）；`inputs.ciLow` 为数值；`method.goalOutcome.rule` 长度 758 字符。

> 附带修复（同一 producer，AC1 暴露）：直调入口原为 `process.exit(main())`，**stdout 走管道时是异步的**，`process.exit` 丢弃未 flush 的字节 —— 43,819 字节的 `--json` 载体在管道里被截断到 ~8,156 字节，`| node -e "JSON.parse(...)"` 报 `SyntaxError: Unterminated string`。改为 `process.exitCode = main()`（退出码语义不变，Node 自然 drain stdout）。这是 AC1/AC2 的 `| node -e` 形态能工作所必需的，不是可选整洁化。

### AC2 — 真实 AC-981 判据在真实 producer 载体上 pass

```
$ node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out .quay/throughput-ab.json
throughput-ab: evaluated baseline=1.611111 candidateLanded=13 candidate=0.5958990077492082 ciLow=-1.447191910953357 guardrails=NOT-EVALUATED (guardrail-carrier-missing) experiments=0 adopted / 10 maintain -> /home/yale/work/quay-worktrees/gap-goal918-goal-outcome-block/.quay/throughput-ab.json
$ node packages/quay/bin/quay.js goal gate AC-981 --root . --dry-run --json | node -e "…（AC2 谓词原文）…"
AC-981 verdict=pass
```

载体由真实 producer 从本 worktree 的真实 `goals/`（361 个 `AC-*.md`）与真实 git 历史生成；guardrails 块在本 worktree 回答 `guardrail-carrier-missing`（该瘦 worktree 无 `.quay/*.jsonl` 生产载体），`goalOutcome` 仍据实给出 `not-achieved`（区间整段低于 +10%），不是 fixture。

### AC3 — 单元七臂 `# fail 0`

```
$ node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"
# tests 50
# pass 50
# fail 0
```

新增 (g1)–(g7) 七臂（`plugin/test/throughput-ab.test.mjs`）：g2 期望 `achieved`、g3 期望 `continue`（退出条件成立但仍有 active AC）、g4 期望 `not-achieved`、g5 期望 `notMet:null`、g6 期望 `verdict:null`、g7 两次 build 之间新激活一条 AC ⇒ `notMet` 自动增长。(g1) 的 active 集合由测试内**独立**的行前缀解析枚举，不复用实现自己的 reader。

### AC4 — 实现能取假（变异臂）

```
# 变异：把两处 verdict 赋值改成常量 'continue'
$ sed -i 's/verdict = "achieved";/verdict = "continue";/; s/verdict = "not-achieved";/verdict = "continue";/' plugin/scripts/throughput-ab.ts
$ node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)|^not ok"
not ok 40 - (g2) no active AC + exit condition met + guardrails satisfied ⇒ achieved
not ok 42 - (g4) the bootstrap interval lies entirely below +10% ⇒ not-achieved with a reading-derived reason
# tests 50
# pass 48
# fail 2

# 复原
$ cp /tmp/ac981-producer.bak plugin/scripts/throughput-ab.ts
$ node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"
# tests 50
# pass 50
# fail 0
```

### DoD 2 / 3

```
$ bash scripts/test.sh --for-task gap-goal918-goal-outcome-block --allow-thin   # 首次 exit 3 = PREBUILT_DIST_MISSING
$ node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist
$ bash scripts/test.sh --for-task gap-goal918-goal-outcome-block --allow-thin
exit=0
$ npx tsc --noEmit -p tsconfig.json
tsc_exit=0
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-goal918-goal-outcome-block --worktree /home/yale/work/quay-worktrees/gap-goal918-goal-outcome-block --merge-target develop
ANTI-DRIFT OK: task gap-goal918-goal-outcome-block — 2 actual file(s), all within declared Touches (3 glob(s))
```

DoD 第 4 条是作者标注的 `（待外部）`（合入 develop 后由 `throughput-ab-refresh` 例程在主检出写入），按本仓既有惯例保持未勾，由 fan-in 的 `pass-external` 臂承载；其可复跑 unpark 检查已在条内给出。
