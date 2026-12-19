---
id: gap-ac1002-coldstart-carrier-consumer-freshness-guard
title: AC-994 读 cold-start 载体时不看 producerBinding 与新鲜度：补消费者侧守卫，使旧生产者或超过载体自声明
  interval 2× 的载体读作非当前证据（AC-1002 的标题缺口）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1002
---
## Finding

AC-1002（GOAL-920，active）要求 cold-start 载体只有在「`producerSha` == 盘上生产者的 `git hash-object`、有 `producedBy`、`producedAt` 落在载体自声明 `intervalMinutes` 的 2× 内」时才算当前证据。它在**生产载体**上已经是绿的：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1002 --root /data/home/yale/work/quay` ⇒ verdict `pass` / exit 0；载体 `.quay/report-goal-920-coldstart.json` 的 `producerBinding` = `{producedBy:"coldstart-warmup-carrier", producerSha:"1f568731140c253395124b425d6655bf78902845"（等于 `git hash-object plugin/scripts/coldstart-warmup-carrier.ts`）, producedAt:"2026-12-19T18:36:32.305Z", intervalMinutes:1440}`。

**缺口在消费者侧，不在载体侧。** `grep -rl report-goal-920-coldstart goals/*.md` 只命中两条记录：AC-994 与 AC-1002。而 AC-994（`goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md`）的判据只读内容布尔，**完全不读 `producerBinding`、也没有任何时间上界**。本轮实跑：以生产载体为底构造四份降级拷贝（各自放进 fixture 根，`goal gate AC-994 --root <fixture>` 读）：

| 载体臂 | AC-994 现判据 verdict | AC-1002 判据 verdict |
|---|---|---|
| `producedAt` 推到 2×interval+2h 之外（陈旧） | **pass** | fail |
| `producerSha` = `'0'.repeat(40)`（旧生产者） | **pass** | not-evaluated |
| `intervalMinutes` = null（无自声明节奏） | **pass** | not-evaluated |
| 删掉 `producerBinding` | **pass** | not-evaluated |

⇒ AC-1002 是**兄弟计量器**，不是消费者：一次 `--run` 写出载体之后，只要 `coldstart-carrier-routine` 停摆（或生产者版本更新使 sha 失配），AC-994 仍然永久为绿 —— 正是 AC-1002 标题括号里点名的那种读法；AC-1002 自己变红**不会**改变 AC-994 的 verdict。要关掉这个缺口，得在 AC-994 的判据里拒绝陈旧/旧生产者载体。

机制先例（同一形态，另一家族）：`tasks/gap-meta-producerbindingguard.md`（AC-982）给 throughput 家族的四个消费者加了「读 `producerBinding`、不匹配即 exit 3」的守卫，**没有**改生产者或刷新例程。本任务照此补 cold-start 家族缺的那一个消费者。

生产者与例程都不需要改：`plugin/scripts/coldstart-warmup-carrier.ts` 已经写 `producerBinding`（且无调度者时 `intervalMinutes` 记 null —— 被 `plugin/test/coldstart-warmup-carrier.test.mjs` arm A 第 156 行钉死，⛔ 不要改成「默认 1440」）；`plugin/scripts/coldstart-carrier-routine.ts` 已按 `DEFAULT_INTERVAL_MINUTES=1440` 把自己的节奏传给生产者。缺的只有 AC-994 判据开头那段守卫。

<!-- dedup-ref --> 相关但非重复（均 done，机制不同，不需要再造并行件）：`tasks/gap-meta-coldstart-warmup-carrier.md`（造出可重跑生产者）、`tasks/gap-meta-coldstart-warmup-carrier-2.md`（真跑一次生产者写出载体）、`tasks/gap-meta-coldstart-carrier-standby-routine-missing.md`（把生产者登记进 quality-gate-driver 例程表）、`tasks/gap-meta-producerbindingguard.md`（另一家族的同一守卫形态）。`task-granularity-advice --touches …` 对本任务 Touches 给出 `peers: []`、`mentions: []`。

## 修法（照此实现，⛔ 不新建并行机制）

1. 把下面这段作为 AC-994 的**新 criterion** 经 goal ABI 写入记录：先落到临时文件，再 `node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-994 --criterion "$(cat /tmp/ac994-criterion.txt)" --root <task worktree>`，随后 `quay goal show AC-994 --json --root <task worktree>` 回读，criterion 必须与写入逐字一致。⛔ 不手改 `goals/*.md` 的 YAML；⛔ 不改 AC-1002 的判据。
2. 更新 `plugin/test/coldstart-warmup-carrier.test.mjs` 的 arm D：它已经用 `ac994Criterion()` 从 goal 记录里读真判据（不是重打），把 pass 臂显式设成 `producerBinding.intervalMinutes = 1440` + `producerBinding.producedAt = new Date().toISOString()`，并新增三臂（陈旧 ⇒ 1、旧 `producerSha` ⇒ 3、`intervalMinutes:null` 或无 `producerBinding` ⇒ 3），保留原有内容红旗（各 ⇒ 1）与 absent ⇒ 3。
3. ⛔ 不改 `plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/scripts/coldstart-carrier-routine.ts`：守卫属于消费者；生产者「无调度者时 intervalMinutes:null」是已钉死的行为。

新的 AC-994 criterion（逐字，单行；守卫在前、既有内容检查在后，退出码：守卫判不了 ⇒ 3，陈旧 ⇒ 1，内容不成立 ⇒ 1）：

```
node -e "const fs=require('fs'),cp=require('child_process');const p='.quay/report-goal-920-coldstart.json';let d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('cold-start carrier unavailable: '+e.message);process.exit(3)}const b=d&&d.producerBinding;if(!b||typeof b!=='object'){console.error('cold-start carrier not evaluated — no producerBinding: a one-shot run cannot be told apart from a live routine');process.exit(3)}let disk=null;try{disk=cp.execFileSync('git',['hash-object','plugin/scripts/coldstart-warmup-carrier.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch(e){}if(typeof b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)||disk===null){console.error('cold-start carrier not evaluated — producer identity unreadable: producerSha='+JSON.stringify(b.producerSha)+', on-disk='+JSON.stringify(disk));process.exit(3)}if(b.producerSha!==disk){console.error('cold-start carrier not evaluated — written by coldstart-warmup-carrier@'+b.producerSha.slice(0,12)+' but the producer on disk is '+disk.slice(0,12)+' -> re-measure before counting this carrier as current evidence');process.exit(3)}const bad=[];if(typeof b.producedBy!=='string'||b.producedBy.trim()==='')bad.push('producerBinding.producedBy missing');if(!Number.isFinite(b.intervalMinutes)||!(b.intervalMinutes>0))bad.push('producerBinding.intervalMinutes='+JSON.stringify(b.intervalMinutes)+' declares no refresh cadence');const t=Date.parse(b.producedAt);if(!Number.isFinite(t))bad.push('producerBinding.producedAt is not parseable');if(bad.length){console.error('cold-start carrier not evaluated — '+bad.join(' | '));process.exit(3)}const ageMin=(Date.now()-t)/60000;if(!(ageMin<=b.intervalMinutes*2)){console.error('cold-start carrier is '+ageMin.toFixed(0)+'min old, beyond 2x its declared '+b.intervalMinutes+'min interval: the routine stopped refreshing it, so it is not current evidence for AC-994');process.exit(1)}const ok=d.goal==='GOAL-920'&&d.benchmark&&d.benchmark.batchSize===10&&Array.isArray(d.benchmark.concurrencyTested)&&[4,8,16].every(x=>d.benchmark.concurrencyTested.includes(x))&&d.warmup&&d.warmup.allWorkspaces===true&&d.warmup.complete===true&&d.warmup.fairnessVerified===true&&d.warmup.restartVerified===true&&d.partialAccess&&d.partialAccess.availableDuringWarmup===true&&d.partialAccess.promotedToLatestOnlyWhenComplete===true&&d.report&&d.report.actualClaudeMapReduce===true&&d.report.citationsValidated===true;if(!ok){console.error('cold-start carrier does not prove measured multi-workspace warmup, resumable fair progress, partial report access, and final Claude report');process.exit(1)}console.log(JSON.stringify({producer:b.producedBy,ageMinutes:+ageMin.toFixed(1),intervalMinutes:b.intervalMinutes,goal:d.goal,benchmark:d.benchmark,warmup:d.warmup,partialAccess:d.partialAccess,report:d.report}))"
```

本任务已在 mock linked worktree 上实跑过这段 criterion 的六臂矩阵（`goal gate AC-994 --root <fixture>`，fixture 只放 `goals/AC-994-*.md` + `.quay/report-goal-920-coldstart.json` + `plugin/scripts/coldstart-warmup-carrier.ts` 拷贝）：`{"arms":6,"ok":true}` / exit 0；把记录换回改前的 develop 版本同一 harness ⇒ exit 1，点名「陈旧 / 旧生产者 / 无 interval / 无 binding 四臂 gave pass」。即它可判真、也可取假。

## Evidence

- AC1（六臂矩阵，命令逐字取自下方 AC 第一条，worktree 内以 cwd=worktree 实跑）⇒ `{"arms":6,"ok":true}` / exit 0：fresh+bound ⇒ pass、陈旧（age > 2×interval）⇒ fail、旧 `producerSha` ⇒ not-evaluated、`intervalMinutes:null` ⇒ not-evaluated、无 `producerBinding` ⇒ not-evaluated、内容红（batchSize=8）⇒ fail。
- AC2 `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ `ℹ tests 7 / ℹ pass 7 / ℹ fail 0`（duration_ms 13211）/ exit 0；arm D 从 goal 记录读真判据（`ac994Criterion()`，非重打），pass 臂显式置 `intervalMinutes=1440` + `producedAt=now`，并新增陈旧 ⇒ 1、旧生产者 ⇒ 3、无 interval ⇒ 3、无 binding ⇒ 3 四臂；既有内容红旗各 ⇒ 1、absent ⇒ 3。
- AC3 `test -z "$(git diff --name-only -- plugin/scripts/coldstart-warmup-carrier.ts plugin/scripts/coldstart-carrier-routine.ts)"` ⇒ exit 0；同两文件对 develop 的 `git diff --name-only develop..HEAD -- …` ⇒ 空（生产者与例程零改动）。
- 负控（DoD2）：同一六臂 harness 对 `git show develop:goals/AC-994-…` 的改前记录（develop detached worktree + node_modules 链接 + `.quay/config.yml`）⇒ exit 1，stderr：`age > 2x declared interval -> fail gave pass | older producer sha -> not-evaluated gave pass | no declared interval -> not-evaluated gave pass | no producerBinding -> not-evaluated gave pass`；换回新记录（本 worktree）⇒ `{"arms":6,"ok":true}` / exit 0。判据能取假，不是恒真。
- DoD3（criterion 真落在记录里）：`quay goal show AC-994 --json --root <wt>` 回读 `criterion` 与 `goals/AC-994-…md` frontmatter 逐字一致 ⇒ `{"readbackEqualsFile":true,"status":"achieved","criterionLen":2855}`；`git diff develop..HEAD -- 'goals/AC-1002-*'` ⇒ 空（AC-1002 判据一字未改）。
- 写入路径：`quay goal write AC-994 --criterion "$(cat /tmp/ac994-criterion.txt)" --root <wt>`（criterion 文本从任务体代码块逐字提取，非重打），goal-store 自提交 `7ecbfb1fb goals: AC-994 field:criterion`。

## ADR-007 dark-axis

- L_D import-graph-check: files=740 edges=2370 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0）
- 本轮只改一条 goal criterion 文本与一个测试文件，未新增/移动模块或依赖边；上面是本轮实跑读数，不是转述。

## Acceptance Criteria

- [x] `node -e "const fs=require('fs'),cp=require('child_process'),os=require('os'),path=require('path');const root=process.cwd();const mainRoot=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8'}).trim());const goalFile=fs.readdirSync(path.join(root,'goals')).find(n=>n.startsWith('AC-994-'));if(!goalFile){console.error('no AC-994 goal record in goals/');process.exit(3)}const basePath=path.join(mainRoot,'.quay','report-goal-920-coldstart.json');if(!fs.existsSync(basePath)){console.error('production carrier unreadable: '+basePath);process.exit(3)}const base=JSON.parse(fs.readFileSync(basePath,'utf8'));const cli=path.join(root,'packages/quay/bin/quay.ts');const run=(mut)=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac994f-'));fs.mkdirSync(path.join(dir,'goals'));fs.copyFileSync(path.join(root,'goals',goalFile),path.join(dir,'goals',goalFile));fs.mkdirSync(path.join(dir,'.quay'));fs.mkdirSync(path.join(dir,'plugin','scripts'),{recursive:true});fs.copyFileSync(path.join(root,'plugin/scripts/coldstart-warmup-carrier.ts'),path.join(dir,'plugin','scripts','coldstart-warmup-carrier.ts'));const c=JSON.parse(JSON.stringify(base));mut(c);fs.writeFileSync(path.join(dir,'.quay','report-goal-920-coldstart.json'),JSON.stringify(c));const r=cp.spawnSync(process.execPath,['--experimental-strip-types',cli,'goal','gate','AC-994','--root',dir,'--json'],{encoding:'utf8'});let v='unparsed';try{v=JSON.parse(r.stdout).event.verdict}catch(e){}fs.rmSync(dir,{recursive:true,force:true});return v};const arms=[['fresh+bound -> pass',c=>{c.producerBinding.producedAt=new Date().toISOString()},'pass'],['age > 2x declared interval -> fail',c=>{c.producerBinding.producedAt=new Date(Date.now()-(c.producerBinding.intervalMinutes*2+120)*60000).toISOString()},'fail'],['older producer sha -> not-evaluated',c=>{c.producerBinding.producerSha='0'.repeat(40)},'not-evaluated'],['no declared interval -> not-evaluated',c=>{c.producerBinding.intervalMinutes=null},'not-evaluated'],['no producerBinding -> not-evaluated',c=>{delete c.producerBinding},'not-evaluated'],['content red (batchSize 8) -> fail',c=>{c.benchmark.batchSize=8},'fail']];const bad=[];for(const [label,mut,expect] of arms){const v=run(mut);if(v!==expect)bad.push(label+' gave '+v)}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({arms:arms.length,ok:true}))"` ⇒ exit 0（六臂矩阵全部符合：fresh+bound ⇒ pass、陈旧 ⇒ fail、旧生产者 ⇒ not-evaluated、无 interval ⇒ not-evaluated、无 binding ⇒ not-evaluated、内容红 ⇒ fail；任一臂不符即 exit 1 并点名）
- [x] `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0（更新后的 arm D 用 goal 记录里的真判据判同一批载体：pass 臂 0、陈旧/旧生产者/无 interval/无 binding 各 1 或 3、absent 3）
- [x] `test -z "$(git diff --name-only -- plugin/scripts/coldstart-warmup-carrier.ts plugin/scripts/coldstart-carrier-routine.ts)"` ⇒ exit 0（生产者与例程零改动；守卫只属于消费者）

## Definition of Done

- [x] 上面三条 AC 实跑通过，命令与 stdout/exit 记录在任务体里（不是「应该会通过」）。
- [x] 负控已记录：同一六臂 harness 改前记录（`git show develop:goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md` 写进临时 worktree 的 `goals/`）⇒ exit 1 且点名陈旧/旧生产者/无 interval/无 binding 四臂 gave pass；换回新记录 ⇒ exit 0。判据能取假，不是恒真。
- [x] criterion 真的落在 goal 记录里而不是只在临时文件：`quay goal show AC-994 --json --root <task worktree>` 回读的 `criterion` 与写进 `goals/AC-994-…md` frontmatter 的字符串逐字一致，且 AC-1002 的判据一字未改。

## Touches

- goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md
- plugin/test/coldstart-warmup-carrier.test.mjs
- tasks/gap-ac1002-coldstart-carrier-consumer-freshness-guard.md
