---
id: gap-goal918-adopted-disposition-two-arm-sign-reconciliation
title: AC-984 的符号对账只在读面成立：producer 的 buildExperiments({root}) 从不读两臂，adopted 条目可与
  −25.14% 的聚合并存并写成 evaluated:true —— 在写面加 adopted×两臂符号对账（反向 ⇒ 具名 not-evaluated）
status: ready
labels:
  - gap
  - mechanism
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-984
---
## Proposal

**（一）立案读数：AC-984 今天在空集上通过（主检出 `/data/home/yale/work/quay`，2026-12-15）**

从 `goals/AC-984-*.md` 用 `yaml` 取 `criterion` 原件后 `bash` 执行，读数逐字：

```
$ bash /tmp/ac984-criterion.sh ; echo EXIT=$?
{"relativeImprovement":-0.251405,"adopted":0}
EXIT=0
```

同一时刻生产载体 `.quay/throughput-ab.json` 的 `experiments` 块：`evaluated=true`、`summary={experiments:10, adopted:0, maintain:10}`、`notEvaluated=[]`；两臂 `baseline.acceptedLandedTasksPerHour=1.611111` / `candidate.acceptedLandedTasksPerHour=1.2060695819762357`（⇒ −25.14%）。⇒ **AC-984 的 `verdict=pass` 是空集上的通过**：符号对账的循环体一次也没有进入（`adopted=0`），它对「adopted 在臂转负后继续通过」这一形态零观测（硬规则 4 推论四的同形：一个能解释现象的空转通过，不是被检验的结论）。

**（二）写面缺口（机制级；行号可核）**

1. 唯一的 experiments 装配点 `plugin/scripts/throughput-ab.ts:3479`：`const experiments = buildExperiments({ root });` —— **两臂速率没有被传进去**。
2. `buildExperiments`（`:2252`）判 adopted 只用两个输入：实验**自己的** artifact 读数（`effect.pointEstimate >= 0.10 && effect.ciLow > 0`，`:2340-2348`）与载体任务 `status === "done"`（`:2349-2383`）。`ExperimentDispositionEntry`（`:1943-1962`）与 `ExperimentsBlock`（`:1964-1976`）里没有任何「与两臂对账」的字段。
3. `plugin/test/throughput-ab.test.mjs:1306`（e2）证明 **adopted 臂可达**：某实验 artifact 记 `upliftPoint:0.42 / ci95Low:0.03 / proceedToEventDispatch:true` 且载体 done ⇒ 产出 `disposition:"adopted", evidence:{taskId,0.42,0.03}` —— 无论两臂是什么状态（该用例根本没有臂输入）。
4. 因此存在一条具名可构造的矛盾态：同一载体里 `entries[i].disposition="adopted"`、`evidence.pointEstimate>0`，而 `baseline→candidate` 为负（今天 −25.14%），且 `experiments.evaluated=true`。AC-976（只读每条 entry 自己的证据）会通过它；AC-984 只在**读**的时候把它判红（exit 1）；**写面没有任何一步拦它**——producer 与 `plugin/scripts/throughput-ab-refresh-routine.ts` 都能把这种载体写成 `evaluated:true`。
5. 本任务的形态不是「机制存在但没人读」，而是「**判据在读面成立、写面零约束，且在空集上真空通过**」：判据能红，但生产者每一轮都可以重新生产一个会被它判红的载体，而今天的读数里判据与被判对象之间没有任何实质联系。

**（三）机制（只加对账；⛔ 不改采纳门槛 / 样本地板 / 两臂定义 / 任何 artifact）**

1. **对账量与 AC-984 同一表达式**：`rel = (candidate.acceptedLandedTasksPerHour - baseline.acceptedLandedTasksPerHour) / baseline.acceptedLandedTasksPerHour`，从**已发布的两臂**重算；⛔ 不复用 `bootstrap.pointEstimate / baseRate`（今天二者数值相同只是巧合；判据要读的量是两臂本身，硬规则 4b：不用派生量代替直接量）。
2. **写面拒绝**：experiments 块装配完成后跑一段**导出的纯函数**对账，对每条 `disposition === "adopted"`：
   - `evidence.pointEstimate` 非有限数 ⇒ 具名 not-evaluated（reason token `accepted-with-non-numeric-evidence`）；
   - `evidence.pointEstimate > 0 && !(rel > 0)` ⇒ 具名 not-evaluated（reason token `adopted-sign-flip-vs-two-arms`），detail 带 AC id 与重算出的 `rel`；
   - 命中任一条 ⇒ 块 `evaluated:false` + 命中条目进 `notEvaluated`（硬规则 3b）。⛔ 不把 adopted 静默改写成 maintain——那会把「自相矛盾」伪装成「有理由的维持」（与 AC-976 ② 同构的谎言）。
3. **三态，不布尔**：`rel` 不可计算时（任一行 `evaluated !== true`、baseline 速率 `null`/≤0、candidate 速率 `null`）**不得**声称已对账，但也**不得**因此把 experiments 块整体判成 not-evaluated（那会撞坏既有的「experiments 独立于主指标样本地板」，`:3476-3478` 的注释）。给独立取值：`armReconciliation: "reconciled" | "not-computable"` + `armReconciliationReason`（非空，点名缺失的输入）+ `armRelativeImprovement`（可计算时数值，否则 `null` —— ⛔ 不写 0，硬规则 6）。判据词表里必须存在「未评估」这一态（硬规则 3）。
4. **接上调用点**：`:3479` 改为把两臂速率传入（`baseline` / `candidate` 在该行**之前**已构造完成，⛔ 不需要重排整个 build）。同时 `method.experiments`（`:3600-3610`）补 `armReconciliationRule` 一条，逐字写死上面这条规则并引用同一个 reason token，使**文档与实现同一句话**（单源；否则下一轮又漂移）。
5. ⛔ 不改 `EXPERIMENT_ADOPTION_BAR`（+10% / CI>0）、不改 `MIN_CANDIDATE_LANDED`、不改两臂窗口与 `changeAnchor`、不碰 `docs/analysis/*.json`、不为了变绿造任何 adopted 条目。

**（四）为什么这不是回声（正臂 / 反臂都能取假）**

反臂：`mkExperimentRoot` fixture 里一条 adopted（`0.42 / 0.03`）+ 两臂 1.0 → 0.7 ⇒ 必须得到 `evaluated:false` 且 `notEvaluated` 点名 `AC-958`（今天它会得到 `evaluated:true / adopted`，这是改动前基线）。正臂：同一条 adopted + 两臂 1.0 → 1.5 ⇒ 必须仍是 `evaluated:true` 且 adopted 保留（证明不是把 adoption 一律禁止）。生产面：生产载体上 `armReconciliation:"reconciled"` 与 `armRelativeImprovement:-0.2514…` 必须真的算出来——`adopted=0` 只说明没有条目被拒，不说明对账没有被执行。

三个新用例名必须分别含 `ac984-a` / `ac984-b` / `ac984-c`（TAP 输出里可见）。

<!-- dedup-ref -->
**（五）查重与粒度**：`grep -rlE '^goal_ac: *"?AC-984"?' tasks/*.md | wc -l` = **0**；`grep -rln 'AC-984' tasks/*.md | wc -l` = **0** ⇒ 本任务是 AC-984 的首个声明者。机制级命中 2 条，均 `done` 且覆盖别的子句：`gap-goal918-maintain-disposition-not-read-by-any-ac.md`（AC-976 的处置**记录本身**）、`gap-meta-throughput-ab.md`（experiments 块的**装配**）；二者都不读两臂速率，也不做符号对账。粒度：`task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --json` ⇒ `peers: []`；`mentions: ["gap-goal918-firstlanding-guardrail-exited-not-landed-rounds"]`（只在正文提到该文件，它自己的 Touches 是护栏面）。**kept separate**：邻居做 AC-973 的护栏越线，本任务做「adopted 证据 × 两臂符号」的对账，实现文件与验收命令都不同。

## AC

- [x] AC1 反臂（写面拒绝可达，行为级，⛔ 不 grep 源码）：`mkExperimentRoot` fixture + AC-958 记 `upliftPoint:0.42, ci95Low:0.03, proceedToEventDispatch:true` + 载体 `status: done`，两臂传 `baseline.acceptedLandedTasksPerHour: 1.0, candidate.acceptedLandedTasksPerHour: 0.7` ⇒ 块 `evaluated:false`、`armReconciliation:"reconciled"`、`armRelativeImprovement ≈ -0.3`、`notEvaluated` 点名 `AC-958` 且 reason 含 `adopted-sign-flip-vs-two-arms`，且该 entry 的 `disposition` **仍是** `adopted`（⛔ 不被静默改写）。命令：`node --test --test-reporter=tap --test-name-pattern='ac984-a' plugin/test/throughput-ab.test.mjs > /tmp/ac984-a.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac984-a.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0||!/ac984-a/.test(s)){console.error('need pass>=1 fail=0 and ac984-a visible; got pass='+(p&&p[1])+' fail='+(f&&f[1]));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ exit 0。
- [x] AC2 正臂（不过度收紧）：同一条 adopted fixture + 两臂 `1.0 → 1.5` ⇒ `evaluated:true`、`armReconciliation:"reconciled"`、`armRelativeImprovement ≈ 0.5`、`summary.adopted === 1`；另十实验原样 fixture（全 maintain）+ 两臂 `1.0 → 0.7` ⇒ `evaluated:true`、`summary.adopted === 0`（对账不触碰 maintain 条目）。命令：同 AC1 但 `--test-name-pattern='ac984-b'`，断言 TAP `# pass >= 2`、`# fail === 0`、`/ac984-b/` 可见。
- [x] AC3 三态（不可计算 ≠ 已对账）：同一条 adopted fixture + `candidate.evaluated:false`（速率 `null`）⇒ `armReconciliation:"not-computable"`、`armReconciliationReason` 非空且点名缺失的输入、`armRelativeImprovement === null`（⛔ 不是 0）、块 `evaluated` 仍为 `true`（experiments 不因主指标未评估而整体降级）；并显式断言 `armReconciliation !== "reconciled"`。命令：同 AC1 但 `--test-name-pattern='ac984-c'`，断言 `# pass >= 1`、`# fail === 0`、`/ac984-c/` 可见。
- [x] AC4 生产面（读生产载体，⛔ 不用 fixture 满足）：用**本 checkout 里改动后的** producer 对主检出真实历史跑一次 `--no-write`：在任务 worktree 里为 `node --experimental-strip-types <worktree>/plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/ac984-live-carrier.json --json --no-write > /tmp/ac984-live.json 2>/tmp/ac984-live.err`（主检出执行时直接 `--root .`），再 `node -e` 断言：`experiments.armReconciliation === "reconciled"`；`experiments.armRelativeImprovement` 与同一文档里重算的 `(candidate.acceptedLandedTasksPerHour - baseline.acceptedLandedTasksPerHour) / baseline.acceptedLandedTasksPerHour` 差 < 1e-6；`experiments.summary.adopted === 0`；`method.experiments.armReconciliationRule` 文本含 `adopted-sign-flip-vs-two-arms`。把该 4 个字段、两条脚本路径与执行时刻贴进正文；再重跑 AC-984 判据原件并贴 `exit` 与 stdout（允许 exit 0；exit 3 时 reason 不得是 sign flip；exit 1 即本任务失败）。
- [x] AC5 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-goal918-adopted-disposition-two-arm-sign-reconciliation --allow-thin` ⇒ exit 0。

## DoD

- [x] 写面真的拒绝：AC1 的 TAP 输出（pass/fail 计数 + 用例名）与断言字段是实跑粘贴；同时贴出「改动前同一条 fixture 的读数」（今天 `disposition:"adopted"` 且 `evaluated:true`），证明是本次改动把它翻红——baseline-red A/B，不是恒真。
- [x] 生产载体带出对账：AC4 的 `armReconciliation` / `armRelativeImprovement` / `summary.adopted` / `method.experiments.armReconciliationRule` 与执行时刻齐备；⛔ 不为满足它改写 `.quay/throughput-ab.json`（全程 `--no-write`）。
- [x] 单源纪律：`method.experiments.armReconciliationRule` 与实现引用同一个 reason token（`adopted-sign-flip-vs-two-arms`），diff 里能同时看到两处；阈值在 diff 中**未变**：`git diff develop -- plugin/scripts/throughput-ab.ts | grep -E '^[+-].*(EXPERIMENT_ADOPTION_BAR|MIN_CANDIDATE_LANDED)'` 无输出。
- [x] 范围纪律：无新增产出路径、无新 `.quay` 载体、无新脚本；`git status --porcelain` 的改动与 `## Touches` 列出的文件一致（⛔ 不含 `docs/analysis/*.json`、`goals/`）。

## Touches

- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab.test.mjs
- tasks/gap-goal918-adopted-disposition-two-arm-sign-reconciliation.md

## Dark Axis

该轴仍暗，理由：本任务只把「adopted 证据的符号 × 两臂符号」这条对账写进 producer 的装配面并补测试；不改变两臂窗口、采样口径、并发、延迟或资源行为，也不引入新的外部依赖 ⇒ 无 L_D / L_G 读数可采。

## Evidence（立案轮读数，2026-12-15，主检出 `/data/home/yale/work/quay`）

```
# 1) AC-984 判据原件实跑（yaml 取 criterion 后 bash）
$ bash /tmp/ac984-criterion.sh ; echo EXIT=$?
{"relativeImprovement":-0.251405,"adopted":0}
EXIT=0

# 2) 生产载体的 experiments 块
$ node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));const e=d.experiments;console.log(JSON.stringify({evaluated:e.evaluated,summary:e.summary,notEvaluated:e.notEvaluated,rel:(d.candidate.acceptedLandedTasksPerHour-d.baseline.acceptedLandedTasksPerHour)/d.baseline.acceptedLandedTasksPerHour}))"
{"evaluated":true,"summary":{"experiments":10,"adopted":0,"maintain":10},"notEvaluated":[],"rel":-0.25140503542199405}

# 3) 装配点从不读两臂
$ grep -n 'buildExperiments({' plugin/scripts/throughput-ab.ts
3479:  const experiments = buildExperiments({ root });

# 4) adopted 臂可达（无臂输入）
$ grep -n 'adopted WITH evidence' plugin/test/throughput-ab.test.mjs
1306:test("(e2) experiments: a clearing A/B reading + a done carrier task ⇒ adopted WITH evidence (the arm is reachable)", (t) => {

# 5) 查重：无任务声明/提到 AC-984
$ grep -rlE '^goal_ac: *"?AC-984"?' tasks/*.md | wc -l
0
$ grep -rln 'AC-984' tasks/*.md | wc -l
0

# 6) 粒度
$ node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab.test.mjs --touches tasks/gap-goal918-adopted-disposition-two-arm-sign-reconciliation.md --json
peers: []
mentions: ["gap-goal918-firstlanding-guardrail-exited-not-landed-rounds"]
```


### 实现轮读数（2026-12-15，worktree `/home/yale/work/quay-worktrees/gap-goal918-adopted-disposition-two-arm-sign-reconciliation`）

- **AC1 反臂（改动后）**：`node --test --test-reporter=tap --test-name-pattern='ac984-a' plugin/test/throughput-ab.test.mjs`
  ⇒ `# tests 1 / # pass 1 / # fail 0`，断言求值器输出 `pass=1 fail=0`；用例名
  `(ac984-a) experiments: an adopted entry whose evidence sign disagrees with the two arms ⇒ evaluated:false + NAMED adopted-sign-flip-vs-two-arms`。
  字段：`evaluated:false`、`armReconciliation:"reconciled"`、`armRelativeImprovement:-0.3`、`notEvaluated` 点名
  `AC-958` 且 reason 含 `adopted-sign-flip-vs-two-arms`、该 entry `disposition` 仍为 `"adopted"`（⛔ 未被静默改写）。
- **AC1 基线红/绿 A/B（同一 fixture，develop 改动前 blob，2026-12-15T04:53Z）**：`node --experimental-strip-types run.mjs` 输出
  `{"code":"develop (pre-change)","evaluated":true,"armReconciliation":"<absent>","armRelativeImprovement":"<absent>","summary":{"experiments":10,"adopted":1,"maintain":9},"ac958":{"disposition":"adopted","evidence":{"taskId":"carrier-ac-958","pointEstimate":0.42,"ciLow":0.03}},"notEvaluated":[]}`
  ⇒ 改动前同一条 fixture 是 `evaluated:true / adopted` 且**无**对账字段；本次改动把它翻成 `evaluated:false + 具名 reason`（不是恒真）。
- **AC2 正臂**：`--test-name-pattern='ac984-b'` ⇒ `# tests 2 / # pass 2 / # fail 0`；arms `1.0 → 1.5` ⇒
  `evaluated:true / adopted=1 / armRelativeImprovement=0.5`，当十实验原样 fixture + arms `1.0 → 0.7` ⇒
  `evaluated:true / adopted=0 / notEvaluated:[]`（对账不触碰 maintain 条目）。
- **AC3 三态**：`--test-name-pattern='ac984-c'` ⇒ `# tests 1 / # pass 1 / # fail 0`；同一条 adopted fixture + `candidate.evaluated:false`
  （速率 null）⇒ `armReconciliation:"not-computable"`、`armReconciliationReason` 含 `candidate.evaluated`、
  `armRelativeImprovement:null`（⛔ 不是 0）、块 `evaluated:true`（不因主指标未评估而整体降级），且显式断言 `armReconciliation !== "reconciled"`。
- **整个测试文件**：`node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs` ⇒ `# tests 66 / # pass 66 / # fail 0`。
- **AC4 生产面**（worktree 改动后 producer，`--no-write`，readAt 2026-12-15T04:51:25.502Z / generatedAt 04:52:00.961Z，real 35.8s）：
  `node --experimental-strip-types <worktree>/plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/ac984-live-carrier.json --json --no-write`
  ⇒ `{"armReconciliation":"reconciled","armRelativeImprovement":-0.25339399531364715,"recomputed":-0.253393995314,"diff":0,"summary":{"experiments":10,"adopted":0,"maintain":10},"ruleHasToken":true,"baselineRate":1.611111,"candidateRate":1.2028651468162346,"baselineEvaluated":true,"candidateEvaluated":true}`；
  `method.experiments.armReconciliationRule` 含 `adopted-sign-flip-vs-two-arms`。全程 `--no-write`，未改写 `.quay/throughput-ab.json`。
- **AC-984 判据原件复跑**：主检出生产载体 `.quay/throughput-ab.json` ⇒ exit 0，stdout `{"relativeImprovement":-0.251405,"adopted":0}`；
  新 producer 输出（复制到临时 `.quay/throughput-ab.json`）⇒ exit 0，stdout `{"relativeImprovement":-0.253394,"adopted":0}`（⛔ 不是 sign flip 拒绝）。
- **AC5 scoped 门**：先按 `PREBUILT_DIST_MISSING` 的指示在 worktree 跑 `build-dist.mjs`×2 + `sync-vendor.sh --sync-dist`，
  再 `bash scripts/test.sh --for-task gap-goal918-adopted-disposition-two-arm-sign-reconciliation --allow-thin` ⇒ exit 0（3m1.4s，fail 0）。
- **DoD 单源 / 阈值未变**：`git diff develop -- plugin/scripts/throughput-ab.ts | grep -E '^[+-].*(EXPERIMENT_ADOPTION_BAR|MIN_CANDIDATE_LANDED)'` ⇒ 无输出；
  `method.experiments.armReconciliationRule` 与实现共同引用 `REASON.adoptedSignFlipVsTwoArms`（同一常量，diff 两处可见）。
- **DoD 范围**：`git status --porcelain` 只有 `plugin/scripts/throughput-ab.ts`、`plugin/test/throughput-ab.test.mjs` 与本任务文件（均在 `## Touches`）；
  无新产出路径、无新 `.quay` 载体、无新脚本。
- **anti-drift / registry**：`anti-drift-touches-check.ts --task … --worktree <wt> --merge-target develop` ⇒ `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches`；
  `registry-bare-filename-scan.ts --check --root <wt>` ⇒ exit 0（PASS，none in dead set）。
