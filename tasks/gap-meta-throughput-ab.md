---
id: gap-meta-throughput-ab
title: throughput-ab 生产者输出 experiments 逐实验处置块（AC-976 的载体块当前无人产出）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-976
---
## Finding
AC-976 读的 `experiments` 块没有任何生产者：`plugin/scripts/throughput-ab.ts` 会写 guardrails 与 complexity.matched，却完全不写 `experiments`；唯一关联任务是 done 且其任务体把该工作推给「另一条执行任务」，于是一条 active 的 goal AC 永远无法被任何刷新满足。

本轮读数（divergences.AC-976.reason）= `"acceptance failed (exit 1) — experiment dispositions not established: carrier has no experiments block, so an experiment that produced no supporting evidence has no recorded maintain outcome, while GOAL-918 requires it to end as maintain"`，采于 2026-12-12T12:59:02Z，由 meta-driver 机械采集。
⚠️ 机制词 `throughput-ab` 命中【已完成】任务：gap-ac972-throughput-routine-witness-anchor.md[done]、gap-goal918-complexity-matched-main-metric.md[done]、gap-goal918-exclusive-arm-window.md[done]、gap-goal918-guardrails-not-read-by-any-ac.md[done]、gap-goal918-maintain-disposition-not-read-by-any-ac.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac976-experiments-probe.json --json --no-write 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{let d;try{d=JSON.parse(s)}catch(e){console.error('producer printed no JSON');process.exit(1)}const ex=d.experiments;if(!ex||typeof ex!=='object'||Array.isArray(ex)){console.error('producer emits no experiments block');process.exit(1)}if(ex.evaluated!==true){console.error('experiments.evaluated='+JSON.stringify(ex.evaluated)+' (not-evaluated must not read as a pass)');process.exit(1)}const expected=[];for(let n=957;n<=966;n++)expected.push('AC-'+n);const entries=Array.isArray(ex.entries)?ex.entries.filter(r=>r&&typeof r==='object'):null;if(!entries){console.error('experiments.entries is not an array');process.exit(1)}const seen={};const bad=[];for(const r of entries){if(typeof r.ac!=='string'){bad.push('entry carries no ac id');continue}if(seen[r.ac])bad.push('duplicate disposition for '+r.ac);seen[r.ac]=r}for(const ac of expected){const r=seen[ac];if(!r){bad.push('no disposition for '+ac);continue}if(r.disposition!=='adopted'&&r.disposition!=='maintain'){bad.push(ac+': disposition='+JSON.stringify(r.disposition));continue}if(r.disposition==='maintain'){const n=typeof r.reason==='string'?r.reason.split('').filter(c=>c.trim()!=='').length:0;if(n<8)bad.push(ac+': maintain without a substantive reason')}}for(const ac of Object.keys(seen))if(!expected.includes(ac))bad.push(ac+' is not one of AC-957..AC-966');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({experiments:expected.length,adopted:expected.filter(a=>seen[a].disposition==='adopted').length}))})"` ⇒ 生产者输出的文档携带 `experiments.evaluated=true`，对 AC-957..AC-966 每条恰有一个 adopted|maintain 处置，且每条 maintain 都有实质理由（≥8 个非空白字符）—— AC-976 的判据随之从「缺块 fail-closed」变成可执行并给出真实判决，而不是靠改 AC 口径换绿。 〔执行轮复核 2026-12-12：本 worktree 实跑 exit=0，逐字打印 `{"experiments":10,"adopted":0}`；goal store 的 AC-976 判据在同一载体上实跑 exit=0，逐字打印 `{"experiments":10,"adopted":0,"maintain":10}`。〕

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红） 〔执行轮复核：实现侧取假已实跑——把 `spec.read(doc)` 换成恒定 `{conclusion:"maintain", reason:"a hardcoded maintain is not a reading"}` 后 (e2)/(e6)/(e7)/(e8) 四臂转红 `tests 36 pass 32 fail 4`；`git checkout` 还原后 `tests 36 pass 36 fail 0`。谓词侧另有 (e3) 缺 artifact、(e4) artifact 损坏、(e5) 任务 store 读不到、(e6)/(e7) 结论与自身读数自相矛盾、(e8) 读数不锚定 done 任务，共 6 个互相可区分的失败原因。〕
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 〔执行轮复核：结论恰是「已有机制在管、缺一块」——`plugin/scripts/throughput-ab.ts` 就是那个唯一生产者（AC-968/973/975 的载体都由它写），本次是**扩写这个生产者**新增 `experiments` 块，没有新建第二个 producer、第二个载体或第二条 AC。十个实验的结论一律**逐字读自各自的 artifact**（`docs/analysis/*.json`），处置锚定到任务 store 里声明 `goal_ac: <AC>` 的载体任务，⛔ 生产侧不写死任何处置。〕

## Evidence（执行轮，2026-12-12）

运行环境：任务 worktree `/home/yale/work/quay-worktrees/gap-meta-throughput-ab`（分支 `task/gap-meta-throughput-ab`，已 merge develop `2f3717d3c1ae39f6cf84b6e47171fd04abdd9d59`）。

### 1) 实现：`buildExperiments()` 的判定规则（写进 carrier `method.experiments`，⛔ 与实现不得分叉）

对 AC-957..AC-966 每条实验：

1. **载体任务** = 任务 store 里 frontmatter `goal_ac: <AC>` 的任务（`readFrontmatter` 共享解析器；目录读不到 ⇒ `null`，⛔ 不当「没有任务」）。
2. **证据** = 该实验**自己的** artifact `docs/analysis/<experiment>.json`，逐字投影它自己记录的 `conclusion` / `reason` / `effect`。
3. **处置**：读数达标（`pointEstimate >= 0.10` 且 `ciLow > 0`）**且**载体任务 `done` ⇒ `adopted` + `{taskId, pointEstimate, ciLow}`；否则 ⇒ `maintain`，理由逐字引用 artifact 自记的那一条。
4. **具名失败**（`evaluated:false`，⛔ 不静默折成 maintain）：artifact 缺失 / 损坏、任务 store 读不到、artifact 结论与自身读数自相矛盾（双向）、读数不锚定 done 任务。

### 2) 十个实验的处置（逐条，来自各自 artifact + 载体任务）

| AC | 实验 | artifact | 载体任务（status） | 处置 | 读数（artifact 自记） |
|---|---|---|---|---|---|
| AC-957 | EXEC-PROFILE | execution-throughput-profile-72h.json | gap-exec-profile-72h-critical-path (done) | maintain | 3 projects / 72h 分阶段基线，不改生产行为 |
| AC-958 | DISPATCH-GAP | dispatch-gap-72h.json | gap-dispatch-gap-slot-to-dispatch (done) | maintain | uplift 0.50%，CI low 0.10% < 门槛 |
| AC-959 | SELECTOR-FASTPATH | selector-fastpath-replay.json | gap-selector-fastpath-deterministic-replay (done) | maintain | 快路已实现未启用（production_default_switched=false），无 tasks/h 读数 |
| AC-960 | EARLY-GATE | early-gate-replay.json | gap-early-gate-ratchet-import-boundary (done) | maintain | replay：避开 6 次 shell / 11794 次 test 执行，wall P95 815ms ≤ 2000ms 预算；无 tasks/h 读数 |
| AC-961 | PROMPT-COMPACT | prompt-compact-replay.json | gap-prompt-compact-driver-retry-packet (done) | maintain | token P50 −26.13% / P95 −27.25%（80 prompts），不是 goal 的 tasks/h 指标 |
| AC-962 | EVENT-DISPATCH | event-dispatch-replay.json | gap-event-dispatch-wakeup-fallback (done) | maintain | uplift 0.50%，CI low 0.10% < 门槛；生产默认仍 polling |
| AC-963 | SHELL-BENCH | shell-exec-bench.json | gap-shell-bench-bash-dash-direct-exec (done) | maintain | 10 个调用点：0 candidate / 10 maintain；未做全局替换 |
| AC-964 | SUITE-PARALLEL | suite-parallel-ab.json | gap-suite-parallel-shard-binding (done) | maintain | wall P95 改善 11% < 20% 门；PSI 恶化；tasks/h 门 not-evaluated |
| AC-965 | FLEET-CONCURRENCY | fleet-concurrency-scan.json | gap-fleet-concurrency-resource-scan (done) | maintain | 无完整安全稳态窗口；4 层 not-evaluated |
| AC-966 | META-INCREMENTAL | meta-incremental-replay.json | gap-meta-incremental-finding-fingerprint (done) | maintain | 工具面 wall P95 降幅 −0.5% < 30% |

⇒ **10 实验 / 0 adopted / 10 maintain**，与十个实验各自 artifact 自记的结论一致（本任务不重判它们，只把处置记录出来）。

### 3) 判据三态（能取真、能取假、未评估与合规不同形）

`node --test plugin/test/throughput-ab.test.mjs` 的 (e1)–(e9) 九臂：

```
(e1) pass            十个真实 artifact ⇒ evaluated:true，10 × maintain，每条 reason ≥8 非空白字符，且 maintain 条目 ⛔ 不带 evidence
(e2) pass            artifact 记录 pointEstimate=0.42 / ciLow=0.03 且载体任务 done ⇒ disposition=adopted + evidence {taskId, 0.42, 0.03}
(e3) exit≠0          AC-963 artifact 缺失 ⇒ evaluated:false + "experiment-dispositions-not-evaluated" + notEvaluated 点名 AC-963 + entry artifactRead:false
(e4) exit≠0          AC-964 artifact 非法 JSON ⇒ evaluated:false + "experiment-artifact-corrupt"
(e5) exit≠0          tasks/ 读不到 ⇒ evaluated:false + "experiment-task-store-unreadable"，entries=[]（⛔ 零不是「没有任务」）
(e6) exit≠0          artifact 说 maintain 而自身读数达标（0.5 / 0.1）⇒ evaluated:false，点名 AC-962
(e7) exit≠0          artifact 说 adopted 而读数 0.06 / 0.004 不达标 ⇒ evaluated:false，entry 仍是 maintain
(e8) exit≠0          读数达标但载体任务 status=ready ⇒ evaluated:false（读数不锚定 done 任务）
(e9) pass            十个**真实** artifact 全部投影出处置（硬规则 4 推论三：不是只有 fixture 能过）
```

实跑读数：`ℹ tests 36 / pass 36 / fail 0`。

### 4) 实现侧取假（改坏实现时会红）

```
$ python: spec.read(doc) → 恒定 {conclusion:"maintain", reason:"a hardcoded maintain is not a reading"}
$ node --test plugin/test/throughput-ab.test.mjs
✖ (e2) / ✖ (e6) / ✖ (e7) / ✖ (e8)          tests 36 pass 32 fail 4
$ cp /tmp/throughput-ab.ts.bak plugin/scripts/throughput-ab.ts && node --test plugin/test/throughput-ab.test.mjs
ℹ tests 36  pass 36  fail 0
```

⇒ 一个「恒写 maintain」的实现会被四条臂当场打红：处置不是常量。

### 5) 门禁

```
$ bash scripts/test.sh --for-task gap-meta-throughput-ab --allow-thin          exit=0
$ node .../anti-drift-touches-check.ts --task gap-meta-throughput-ab --worktree <wt> --merge-target develop
ANTI-DRIFT OK: task gap-meta-throughput-ab — 2 actual file(s), all within declared Touches (3 glob(s))
$ npx tsc --noEmit -p tsconfig.json                                          exit=0
```

（首次 scoped 门 exit=3 = `PREBUILT_DIST_MISSING`；在本 worktree 跑完 `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist` 三条后重跑 exit=0。）

### 6) 生产面（待外部，不在本任务可观测范围内）

goal-driver 读的是**主检出**的 `.quay/throughput-ab.json`；本任务的写入面是 worktree（⛔ 未向主检出写文件）。主检出侧由 AC-971/AC-972 的 `throughput-ab-refresh` 例程（quality driver，default-on）在代码合入后自动重测并覆盖载体——那一刻同样的 `experiments` 块才会出现在主检出里。可复跑的 unpark 检查（期望 `hasBlock:true,evaluated:true` 且 `entries.length=10`）：

```bash
cd /data/home/yale/work/quay && node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));const e=d.experiments;console.log(JSON.stringify({hasBlock:!!e,evaluated:e&&e.evaluated,entries:e&&e.entries&&e.entries.length,adopted:e&&e.summary&&e.summary.adopted,maintain:e&&e.summary&&e.summary.maintain}))"
```

## Dark Axis
- 该轴仍暗,理由: 本改动只在既有生产者里新增一段只读的 artifact + 任务 store 读数（读 `docs/analysis/*.json` 与 `tasks/*.md` 的 frontmatter），不新增模块间 import 边、不新增包依赖、不改任何生产默认，L_D/L_G 的依赖图与环结构不变，故无可采的数值读数。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-throughput-ab.md`