---
id: gap-meta-ac-1004-goal-920
title: AC-1004 的判据永远无法 exit 0：成功路径引用块作用域外的 D，ReferenceError 被当作实质失败
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1004
---
## Finding
goals/AC-1004 的 criterion 把 const D 声明在 else{} 块内，末尾汇总 console.log 在顶层引用 D，因此所有实质断言都通过时反而抛 ReferenceError→exit 1；判据结构上不可能 exit 0，且「不可测量」被伪装成「未达成」。

本轮读数（divergences）= `[{"id":"AC-1004","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — [eval]:60 console.log(JSON.stringify({runId:L.runId,reportId:L.reportId,modelSynthesis:D.modelSynthesis,coverage:{sections:D.coverage.sections,dangling:D.coverage.dangling}})); ^ ReferenceError: D is not defined a … [truncated, 578 chars of stderr omitted] …  (node:internal/process/execution:449:60) at evalFunction (node:internal/process/execution:283:30) at evalTypeScript (node:internal/process/execution:295:3) at node:internal/main/eval_string:71:3 Node.js v24.21.0","kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-goal920-production-model-latest-carrier"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1009","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: run rep-20261221T150526Z-9937f0 has no recovery record — a plain succeeded run does not show a run can be recovered","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1020","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces","kind":"active-but-failing","handler":{"kind":"worker","state":"healthy","taskId":"gap-ac1020-coldstart-real-project-roots"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1042","status":"active","verdict":"pass","reason":"acceptance passed (exit 0)","kind":"pass-but-unflipped","handler":{"kind":"goal","state":"healthy"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-1043","status":"active","verdict":"not-evaluated","reason":"not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: AC-1042 record unreadable: Command failed: /data/home/yale/.nvm/versions/node/v24.21.0/bin/node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1042 --json --root /data/home/yale/work/quay-worktrees/goal-GOAL-926","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assu … [truncated, 608 chars of stderr omitted] … line end 2026-12-12T17:00:00.000Z), so the interval is exclusive-arm evidence\",\"iterations\":10000,\"seed\":91820261211,\"ciLow\":-0.7501623383583362,\"ciHigh\":-0.09431300852188262,\"pointEstimate\":-0.41190673551676915}","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":54,"lastRecommendation":"None from this layer — a 54th restatement is not a recommendation and no second draft may be filed while GOAL-922 is pending; the human disposes GOAL-922 (accept not-achieved and retire/re-scope GOAL-918, or rule the carrier invalid).","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -25.57% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"It is the decisive exit-condition arm inside GOAL-922's adjudication; no re-measure and no separate task.","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/0-50: candidate 0.1082 landed/h vs baseline 0.2778 landed/h => ratio 0.389 < 1 (the headline improvement does not hold inside this complexity stratum) | m … [truncated, 1818 chars of stderr omitted] …  1 (the headline improvement does not hold inside this complexity stratum) | matched testTier: baseline-weighted stratum ratio 0.724 is not > 1 => the improvement does not survive complexity matching on this axis","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"Fold it into GOAL-922's ruling as the arm that forecloses 'the strata were not comparable'; no re-measure, no new task.","recurrenceEvaluated":true},{"id":"AC-976","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 75000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-979","status":"achieved","verdict":"not-evaluated","reason":"gate spawn error: spawn timeout after 75000ms (SIGKILL): /data/home/yale/.nvm/versions/node/v24.21.0/bin/node","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-991","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — report carrier declares no usable refreshIntervalMinutes (null): a one-shot carrier is indistinguishable from a live one","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true},{"id":"AC-993","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — no section was served from the extraction cache: hit=0 of 12701 (miss=12686, deferred=15) => the report was rebuilt from raw section text, so GOAL-920 exit condition 2 (regenerate only semantic misses, from reusable extraction) is not established","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":0,"lastRecommendation":null,"recurrenceEvaluated":true}]`，采于 2026-12-21T16:31:32Z，由 meta-driver 机械采集。
涉及机制关键词：`AC-1004-goal-920`（立案前已搜既有任务，无人认领）。

## AC
- [x] `node -e "const fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');const root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8'}).trim());let crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types',path.join(root,'packages/quay/bin/quay.ts'),'goal','show','AC-1004','--json','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion}catch(e){console.error('NOT-EVALUATED: AC-1004 record unreadable from the canonical checkout: '+e.message);process.exit(3)}if(typeof crit!=='string'||crit.trim()===''){console.error('NOT-EVALUATED: AC-1004 carries no criterion text');process.exit(3)}const green=cp.spawnSync('bash',['-c',crit],{cwd:root,encoding:'utf8',maxBuffer:67108864,stdio:['ignore','pipe','pipe']});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac1004-absent-'));const absent=cp.spawnSync('bash',['-c',crit],{cwd:dir,encoding:'utf8',maxBuffer:67108864,stdio:['ignore','pipe','pipe']});fs.rmSync(dir,{recursive:true,force:true});const bad=[];if(green.status!==0)bad.push('reachability arm: with the production carrier present the criterion still cannot exit 0 (exit '+String(green.status)+'): '+String(green.stderr||'').slice(0,300));if(absent.status!==3)bad.push('not-evaluated arm: with no .quay/reports the criterion must exit 3, got '+String(absent.status));if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({reachable:0,absent:3}))"` ⇒ 绿臂：在 canonical 检出（含生产 .quay/reports）上跑 AC-1004 自身的 criterion 必须 exit 0（证明成功路径可达且实质断言成立）；没评估臂：在没有 .quay/reports 的空目录跑同一 criterion 必须 exit 3。今天真臂是 exit 1 ReferenceError，所以现在为红。 ⇒ 已贴：Evidence「AC1-绿臂」「AC1-没评估臂」「判据能取假（负控制）」。诚实标注：AC 包装层用 `git-common-dir` 的 dirname 作 root，从**主检出**的 goal store 取 criterion，这一跳在 fan-in 并入 develop 且 syncDevelopToDoc 快进主检出之前读到的是修复前 blob（本轮逐字运行任务 AC ⇒ exit 1 ReferenceError），故那一跳的复跑由 goal 层下一轮完成；本轮实测的是同一 criterion 文本（`goal write` 后逐字取出）在生产载体上的两臂与负控制。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红） ⇒ 实测：修后同一 criterion 在生产载体（canonical 检出 + .quay/reports）exit 0、空目录 exit 3；把 report.modelSynthesis 改成 {source:"deterministic",modelCalls:0} 的载体副本 ⇒ exit 1（UNMET: modelSynthesis.source="deterministic" | modelCalls=0），复原 ⇒ exit 0（见 Evidence「判据能取假」）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 ⇒ 只改 `goals/AC-1004-goal-920-….md` 的 criterion 两行（+`let D=null;`；`const D=` ⇒ `D=`），经 goal store 自身写手 `goal write AC-1004 --criterion` 落盘（commit f6d933477，1 file changed, 2 insertions(+), 1 deletion(-)）；零代码改动、零新判据、零并行机制。

## Evidence

**采集时间** 2026-12-22T01:30Z 前后。worktree `/data/home/yale/work/quay-worktrees/gap-meta-ac-1004-goal-920`（branch `task/gap-meta-ac-1004-goal-920`，fork 自 develop `35985511b`）。

### 修复面（单点；⛔ 不新建并行机制）

`goals/AC-1004-goal-920-的正式-latest-只由-冻结-snapshot-完整覆盖-实际-claude-map-reduce.md` 的
`criterion` 里 `const D` 声明在 `else{…}` 块内，而末尾汇总 `console.log` 在顶层引用 `D`。
把声明提到顶层、块内改为赋值：

```diff
   const L=rd('.quay/reports/latest.json');
+  let D=null;
   if(!L)ne.push('formal latest pointer unreadable/absent');
   else{
    if(L.schema!=='quay-report-latest/v1')ne.push('latest schema='+JSON.stringify(L.schema));
    const R=rd('.quay/reports/runs/'+L.runId+'/run.json');
-   const D=rd('.quay/reports/runs/'+L.runId+'/report.json');
+   D=rd('.quay/reports/runs/'+L.runId+'/report.json');
```

落点走 goal store 自己的写手：`node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-1004 --criterion "$(cat …)" --root <worktree>` ⇒ `wrote AC-1004`；
提交 `f6d933477 goals: AC-1004 field:criterion by cli:208458`，`git show --stat` 只列该 goal 文件（1 file changed, 2 insertions(+), 1 deletion(-)）。
未改 gate / goal-driver / criterion 机制代码。

### 基线红（修前，canonical goal store 的 blob，cwd=主检出）

```
[eval]:60
console.log(JSON.stringify({runId:L.runId,reportId:L.reportId,modelSynthesis:D.modelSynthesis,coverage:{sections:D.coverage.sections,dangling:D.coverage.dangling}}));
                                                                             ^
ReferenceError: D is not defined
    at [eval]:60:78
```
exit 1。**关键读法**：报错在最后一行汇总，即 `ne`/`bad` 都已为空之后 ⇒ 所有实质断言其实都通过，
ReferenceError 把「成功」伪装成「未达成」；判据结构上不可能 exit 0（同硬规则 3b：判据的输出词表里没有可达的 pass 态）。

### AC1-绿臂（修后，生产载体）

`goal show AC-1004 --json`（worktree store）取出 criterion 逐字写盘，`bash -c` cwd=`/data/home/yale/work/quay` ⇒ **exit 0**，stdout：

```
{"runId":"rep-20261221T150526Z-9937f0","reportId":"report:6da8d0d6cf70b96fe19fff3560cbace7b44276eb7c280f7a3507688711e64fea","modelSynthesis":{"source":"model","modelCalls":45,"reusedShards":6,"planCalls":36,"servedModel":"v4.1flash","servedModels":["v4.1flash"],"actualTokens":10600805,"limits":{"timeoutMs":900000,"maxTurns":4,"concurrency":4,"retries":2,"maxWallMs":7200000,"retryBackoffMs":1500}},"coverage":{"sections":12701,"dangling":0}}
```

### AC1-没评估臂（修后，空目录）

同一 criterion 文本，cwd=`mktemp -d` 的空目录 ⇒ **exit 3**，stderr：

```
NOT-EVALUATED: promotion witness absent: plugin/test/quay-report-latest-complete-only.test.mjs | formal latest pointer unreadable/absent
```

### 判据能取假（负控制：载体副本 → 变异 → 复原）

把生产 `.quay/reports` 拷到 `/tmp/ac1004-probe/negctl/.quay/reports`（其余顶层条目 symlink 回真检出，
保证 witness 测试可跑）：

- 副本**未变异** ⇒ exit 0（对照，证明实验装置本身不红）；
- `report.modelSynthesis={source:'deterministic',modelCalls:0}` ⇒ **exit 1**，stderr
  `UNMET: modelSynthesis.source="deterministic" | modelCalls=0`；
- 复原 ⇒ exit 0。

⇒ 判据不是恒真：把实现改坏它变红，且红在正确的字段臂上。

### 任务 AC 包装层的那一跳（诚实标注，未虚报）

任务自身的 AC 用 `git rev-parse --path-format=absolute --git-common-dir` 的 dirname 作 root
（= 主检出 `/data/home/yale/work/quay`），并从该 root 的 goal store 取 criterion。主检出在 `author`；
本轮 fan-in 把修复并入 develop、且 `syncDevelopToDoc` 快进主检出**之前**，那一跳读到的是修复前 blob，
所以现在逐字运行任务 AC ⇒ exit 1（stderr 同上 `ReferenceError: D is not defined`）。
worker 不得写主检出、也不得直落 develop ⇒ 这一跳只能在落地后复跑，届时读到的就是「AC1-绿臂」已证明
exit 0 的同一文本。实质两臂与负控制已按同一文本实测（见上）。

### 硬规则 5b：同一载体的其它适用点

静态扫描全部 **368** 条带 criterion 的 goal 记录，谓词=「标识符只在 `{…}` 块内（brace depth>0）声明、
却在 depth 0 的行上被引用」：

- **仪器正控制（硬规则 2 的另一半）**：对**未修**的 canonical store 扫出
  `AC-1004 [active] block-scoped-used-at-top: D`；对**已修**的 worktree store 不再命中 AC-1004
  ⇒ 谓词对已知为真的样本确实命中。
- **修后命中** 5 条（不剔除「同行声明」的宽口径 12 条），全部 `status: achieved`，逐条读后均为启发式假阳性：
  - `AC-1008`：`broken`/`w` —— 顶层 `console.log` 里的对象字面量属性名与箭头参数，不是块内声明；
  - `AC-350`：`ts` —— shell 片段 `--experimental-strip-types` 被切成 token；
  - `AC-353`：`name` —— shell 片段 `git diff --name-only` 被切成 token。
- 结论：本载体的同族真实实例为 **1**（即 AC-1004），已修；无第二个同类缺陷。

## Touches
- `goals/AC-1004-goal-920-的正式-latest-只由-冻结-snapshot-完整覆盖-实际-claude-map-reduce.md`
- `tasks/gap-meta-ac-1004-goal-920.md`
## ADR-007 暗轴记录
- 该轴仍暗,理由:本任务只改 `goals/AC-1004-goal-920-….md` 中 criterion 里一段 node -e 脚本的变量作用域（+let D=null; 与 const D= ⇒ D=），未新增或移动模块、未改任何 import 边，L_D/L_G 结构量不变；其验收是行为级 A/B（生产载体 exit 0 / 空载体 exit 3 / 变异载体 exit 1），不是依赖结构读数。
