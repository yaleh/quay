---
id: gap-goal918-ac-record-timeoutms
title: AC-985 仍红：GOAL-918 的 13 条 AC 记录缺 record timeoutMs（判据已诚实、载体未补），按实测成本逐条声明
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-985
---
## Finding

**本轮逐字读数（2026-12-15，主检出 `/data/home/yale/work/quay`，分支 `author`）**：把 AC-985 的记录取出、用**它自己的 criterion**（从 goal store 读，不重打）在仓库根跑：

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal get AC-985 --json --store --root .   # 取 .criterion
$ bash -c "$criterion"
⇒ exit 1
GOAL-918 ACs whose criterion spawns node --test but declare no record timeoutMs (so the gate resolves the
60000ms default and the host can silently kill the measurement):
AC-957,AC-958,AC-959,AC-960,AC-961,AC-962,AC-963,AC-964,AC-965,AC-966,AC-968,AC-972,AC-985
```

goal 记录侧同一读数：`goal get <id> --json` 对这 13 条全部 `timeoutMs: undefined`；`goal gate AC-985 --dry-run --json` 报 `"timeoutMs": 60000`（`resolveAcceptanceTimeout` 落在 default 档）。AC-985 记录自带的 `evidence`（2026-12-15T08:01:24Z，verdict `fail`）就是这条读数。

**为什么上一次的修复没顶住（必答项）**：`tasks/gap-meta-ac-985.md`（status `done`，`goal_ac: AC-985`）修的是**判据自身**——文件名谓词 `/^AC-\d+\.md$/` 改成 `/^AC-\d+(-.*)?\.md$/`，把一个恒真门翻成真测量。**那一半成立且没退**：本轮这 13 条清单正是它开始测量的产物。但它的实现轮读数已经把这份清单写成「13 条被看见……正是预期的『正确变红』」，把「给这 13 条补期限」留给了后续，**而那个后续从未立案**。AC-985 的 `expect` 要的是两半：判据看得见（已有）+ 被看见的记录自带期限（缺）。本任务补第二半，⛔ 不是再改一次判据。

**位置判定（硬规则 2：不按关键词）**：这 13 条里 **11 条的 `criterion:` 字段真的 spawn 测试文件**（AC-957..AC-966、AC-972，逐条形如 `node --test plugin/test/<file>.test.mjs && …`）；另外 **2 条只是 frontmatter 的散文里出现该字符串**——AC-968 在 `expect` 里举了 `` `node --test <file>.test.mjs && quay task check <task>` `` 作例子，AC-985 在 `title` 里写了 `node --test`。这两条仍然要声明期限，理由不是为了让门变绿：AC-985 的 `origin` 已实测**连纯 `node -e` 的 AC-970 都死在同一个 75000ms 外框上**（`goalDriverChildTimeoutMs` = inner 60000 + `GOAL_DRIVER_SPAWN_GRACE_MS` 15000），而 AC-968 的 criterion 还要读生产载体 `.quay/throughput-ab.json`。⇒ 「未声明的期限」不是 test-spawn 专属风险。

**机制（已有，不新建）**：`packages/quay/src/domain/gate-run-options.ts` 的 `resolveAcceptanceTimeout` 优先级是 **record `timeoutMs` > `QUAY_ACCEPTANCE_TIMEOUT_MS` > `DEFAULT_ACCEPTANCE_TIMEOUT_MS`(60000)**；`packages/quay/src/core/goal-store.ts` 的 `goalDriverChildTimeoutMs` 把驱动侧外框派生为 inner + (judge) + 15000 grace，永不写成可低于 inner 的字面量。写面是 `quay goal write <id> --timeout-ms <ms>`：`packages/quay/src/cli/goal.ts` 的 `STORE_ONLY_WRITE_FLAGS` 收了 `timeout-ms`，并注明 ABI 路由会**静默丢弃**它（硬规则 3b）⇒ ⛔ 别拿 MCP `goal_write` 当声明的证据，落地后要用 `goal get` 读回。已在 temp 副本实测：`goal write AC-957 --timeout-ms 120000 --root <tmp>` ⇒ frontmatter 落 `timeoutMs: 120000`（行首、`[1-9][0-9]*` 形态，正是判据正则要的形态），`origin`/`criterion` 原样保留（patch 语义：省略即保持），并生成提交 `goals: AC-957 field:timeoutMs by cli:…`。

**去重 / 合并**：带 `goal_ac: AC-985` 的任务只有 `tasks/gap-meta-ac-985.md`（done；机制是判据谓词，不是记录声明）；`task-granularity-advice.ts` 对这 13 个 goal 文件报 `peers: []`、`mentions: []`。⇒ 独立立案，无重复、无合并候选。

## 实现路径（供执行轮）

1. **逐条实测**：`goal gate <id> --dry-run --json` 同时给出该 criterion 的实际墙钟耗时与该次解析到的期限（现在一律 60000）。用 `date +%s%3N` 前后夹住计时；13 条都跑一遍，把耗时毫秒数写进下面的块。⛔ 不把 60000 抄成「实测」——那不是测量。
2. **逐条写入**：`node --experimental-strip-types packages/quay/bin/quay.ts goal write <id> --timeout-ms <ms> --root <worktree>`，值从该条的实测耗时派生（必须严格大于实测，且不得等于 60000 默认值；本任务不设数值阈值，选值的人对 margin 负责并在读数里说明）。
3. **验证**：跑下面 4 条 AC；命令与输出贴进「实现轮读数」。
4. **分叉处理**：生产侧 goal-driver 会继续写主检出的 `AC-985` 状态/证据。若工作树内的 `goals/AC-985-….md` 与 develop 侧分叉，取 develop 侧，再把 `timeoutMs:` 这一行重新落上去（⛔ 不为了让合并干净而丢掉期限行）。

测量块（执行轮填写；`#` 开头行不算数据）：

AC985-MEASUREMENTS-BEGIN
# <AC id> <实测墙钟 ms> <声明的 timeoutMs>
AC-957 1927 90000
AC-958 1148 90000
AC-959 8907 90000
AC-960 7241 90000
AC-961 9447 90000
AC-962 24450 105000
AC-963 1363 90000
AC-964 29912 120000
AC-965 3596 90000
AC-966 1944 90000
AC-968 2952 90000
AC-972 1037 90000
AC-985 436 90000
AC985-MEASUREMENTS-END

## 实现轮读数（2026-12-15，工作树 `/data/home/yale/work/quay-worktrees/gap-goal918-ac-record-timeoutms`）

### 测量与取值规则

- 每条都用 `date +%s%3N` 前后夹住 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate <id> --dry-run --json --timeout 600000 --root .`（`--dry-run` 不落 ledger；`--timeout 600000` 只是把**测量这一跑**的上限抬高——测量时这些记录还没有 `timeoutMs`，若不抬，门会按 60000 默认值把它砍掉，测到的就是"默认期限"而不是该条目的成本）。
- 取值规则：`declaredMs = max(90000, ceil_to_15s(measuredMs × 4))`——至少 4× 实测、至少 90s。90s floor 不是照抄默认值（60000 仍低于它）：13 条里 11 条的实测在 0.4–9.4s，4× 仍 < 90s，选 90s 是为了让最便宜的一条也不再停在一个**负载中的宿主机能随手打穿**的档位；两条最慢的按同一规则各自抬档。
- 测量时宿主：128 核，loadavg 31.4 / 33.9 / 41.4（`uptime`）——即读数本身取自带负载的宿主机，不是空机理想值。
- 抬档的两条：AC-962 → 105000（4×24450 = 97800，向上取 15s 格）；AC-964 → 120000（4×29912 = 119648）。
- AC-968 的 2952ms 取自**生产载体在读**的主检出（`.quay/throughput-ab.json` 存在）；同一 criterion 在工作树里 425ms 就 exit 3（carrier 不在工作树），那是"读不到"而不是它的成本，故不采用。2952ms 那一跑把判据逻辑（含 seeded bootstrap）全部跑完了，exit 1 的原因是 CI 下界 > 0 不成立，不是早退。
- 验证轮重测（DoD 第 2 条，最慢两条，在**各自声明值已生效**下）：AC-962 重测 23543ms、deadline=105000、verdict=pass；AC-964 重测 29051ms、deadline=120000、verdict=pass。两条都仍满足 `declaredMs > measuredMs`。

### 判据修复（必答项：为什么"只补记录"不够）

补齐 13 条记录后，AC-985 的 criterion **仍然**点名 `AC-985`。原因不是记录没补上，而是判据在自己的文本上解析自己：原判据用 `const parts=t.split('---');const fm=parts.length>2?parts[1]:''` 取 frontmatter，而**它自己的 `criterion` 正文里就含有 `split('---')`** ⇒ AC-985 文件 `split('---')` 得到 4 段，`parts[1]` 在 `split('` 处截断，`timeoutMs:`（序列化在 `criterion` 之后）永远落在 `parts[3]`，判据因此**永远看不见自己的期限行**。这是"判据的输入包含判据自身"一类，任何只补记录的路线都无法让它变绿。

修复**只改解析、不改范围**：frontmatter 改为**按行**取（第一行 `---` 之后、下一条**整行等于** `---` 之前），分隔符用 `String.fromCharCode(45).repeat(3)` 生成，使该记录文本里不再出现字面三段横线；谓词其余部分（`goal: GOAL-918` + `/node --test/` + `^timeoutMs: [1-9][0-9]*$`）**逐字保留**。⇒
- `checked` 仍是 **13**（没有从 13 张掉到 0 张，也没有把 AC-968 / AC-985 排除——两条声明都保留）；
- 第 3 条负控制实跑通过：armA 绿、armB 只点名 AC-957；
- 写入面是 `quay goal write AC-985 --criterion <new>`（提交 `goals: AC-985 field:criterion by cli:…`），⛔ 没有手改 `goals/*.md`。

### AC 实跑输出（逐条）

- AC-1（把 store 里的 criterion 逐字取出后跑）：`{"checked":13,"missing":0}`，exit 0。
- AC-2（13 条 record 源 + 端到端期限）：13 条全部 `source: "record"`；`{"gateEndToEnd":90000}`，exit 0。逐条声明：AC-957/958/959/960/961/963/965/966/968/972/985 = 90000，AC-962 = 105000，AC-964 = 120000。
- AC-3（负控制）：`{"armA":"green","armB":"red-naming-AC-957"}`，exit 0。
- AC-4（测量块自洽）：`{"rows":13}`，exit 0。
- goal store 侧独立判定：`goal gate AC-985 --json`（非 dry-run）⇒ `{"verdict":"pass","timeoutMs":90000,"dryRun":false}`，`.quay/gate-events.jsonl` 新增 `{"item_id":"AC-985","verdict":"pass","timestamp":"2026-12-15T08:32:57.226Z"}`。

### 暗轴

该轴仍暗,理由：本任务只经 goal store 写手为 13 份 goal 记录补 `timeoutMs` 声明、并修复 AC-985 判据自身的 frontmatter 解析，不触碰 `packages/` 的依赖结构、模块边界或重复抽象，L_D/L_G 轴对此类记录声明没有信号。

## AC

- [x] AC-985 的 criterion 从 goal store 取出后逐字运行（不重打）在仓库根 exit 0，其 stdout 的 `missing` 为 0 且 `checked >= 11`：`node -e "const cp=require('child_process');const root=process.cwd();const show=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','get','AC-985','--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));const r=cp.spawnSync('bash',['-c',show.criterion],{cwd:root,encoding:'utf8'});if(r.status!==0){console.error('AC-985 criterion exit '+r.status+': '+String(r.stderr||'').trim());process.exit(1)}let o;try{o=JSON.parse(String(r.stdout))}catch(e){console.error('criterion stdout is not the expected JSON: '+String(r.stdout).slice(0,200));process.exit(1)}if(o.missing!==0||!(o.checked>=11)){console.error('unexpected reading: '+String(r.stdout));process.exit(1)}console.log(JSON.stringify(o))"`
- [x] 这 13 条记录的 `timeoutMs` 都是正整数字段，且 `resolveAcceptanceTimeout` 对每条返回 `source: "record"` 与该值（不再落 env/default 档）；端到端再取一次 `goal gate AC-985 --dry-run --json`，其 `timeoutMs` 必须等于 AC-985 记录声明值而不是 60000：`node --experimental-strip-types -e "const cp=require('child_process'),path=require('path'),{pathToFileURL}=require('url');const root=process.cwd();const CLI=['--experimental-strip-types','packages/quay/bin/quay.ts'];const ids=['AC-957','AC-958','AC-959','AC-960','AC-961','AC-962','AC-963','AC-964','AC-965','AC-966','AC-968','AC-972','AC-985'];const get=id=>JSON.parse(cp.execFileSync(process.execPath,[...CLI,'goal','get',id,'--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));import(pathToFileURL(path.join(root,'packages/quay/src/domain/gate-run-options.ts')).href).then(m=>{const bad=[],rows=[];for(const id of ids){const declared=get(id).timeoutMs;const res=m.resolveAcceptanceTimeout(declared);rows.push({id,declared:declared===undefined?null:declared,source:res.source,resolved:res.timeoutMs});if(!(typeof declared==='number'&&Number.isInteger(declared)&&declared>0))bad.push(id+': no record timeoutMs');else if(res.source!=='record'||res.timeoutMs!==declared)bad.push(id+': resolved from '+res.source+' ('+res.timeoutMs+') not the record')}const g=cp.spawnSync(process.execPath,[...CLI,'goal','gate','AC-985','--dry-run','--json','--root',root],{encoding:'utf8'});let gj=null;try{gj=JSON.parse(String(g.stdout))}catch(e){}const d985=get('AC-985').timeoutMs;if(!gj)bad.push('goal gate AC-985 --dry-run --json produced no JSON (exit '+g.status+'): '+String(g.stderr).slice(0,200));else if(gj.timeoutMs!==d985)bad.push('end-to-end gate resolved '+gj.timeoutMs+'ms for AC-985, not the declared '+d985);if(bad.length){console.error('record deadlines not in force: '+bad.join(' | '));process.exit(1)}console.log(JSON.stringify({rows,gateEndToEnd:gj.timeoutMs}))}).catch(e=>{console.error(String(e&&e.message||e));process.exit(1)})"`
- [x] 负控制（判据能取假，且它的 pass 是真测量）：把真实 `goals/` 拷到临时目录后逐字跑同一 criterion ⇒ exit 0；再在该副本里删掉 AC-957 的 `timeoutMs:` 行 ⇒ exit 1 且 stderr 只点名 AC-957：`node -e "const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');const root=process.cwd();const crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','get','AC-985','--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion;const mk=()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ac985-'));fs.cpSync(path.join(root,'goals'),path.join(d,'goals'),{recursive:true});return d};const run=d=>cp.spawnSync('bash',['-c',crit],{cwd:d,encoding:'utf8'});const a=mk();const fa=run(a);fs.rmSync(a,{recursive:true,force:true});if(fa.status!==0){console.error('arm A (the real records copied verbatim) is RED: '+String(fa.stderr||'').trim());process.exit(1)}const b=mk();const target=fs.readdirSync(path.join(b,'goals')).find(f=>/^AC-957-.*\.md$/.test(f));if(!target){console.error('fixture: AC-957 record not found in the copy');process.exit(1)}const p=path.join(b,'goals',target);const before=fs.readFileSync(p,'utf8');const after=before.replace(/^timeoutMs: [0-9]+\n/m,'');if(after===before){console.error('fixture: AC-957 declares no timeoutMs line to strip');process.exit(1)}fs.writeFileSync(p,after);const fb=run(b);fs.rmSync(b,{recursive:true,force:true});const err=String(fb.stderr||'').trim();if(fb.status!==1||!/: AC-957$/.test(err)||/AC-958/.test(err)){console.error('arm B (AC-957 timeoutMs stripped) did not name exactly AC-957: exit '+fb.status+' stderr='+err);process.exit(1)}console.log(JSON.stringify({armA:'green',armB:'red-naming-AC-957'}))"`
- [x] 每个声明值都来自本轮实测而不是默认值：任务体的 `AC985-MEASUREMENTS` 块里 13 行 `<id> <measuredMs> <declaredMs>` 全部满足 `measuredMs > 0`、`declaredMs > measuredMs`、且 `declaredMs !== DEFAULT_ACCEPTANCE_TIMEOUT_MS`：`node --experimental-strip-types -e "const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');const root=process.cwd();const body=fs.readFileSync('tasks/gap-goal918-ac-record-timeoutms.md','utf8');const M='AC985-MEASUREMENTS-';const OPEN=M+'BEGIN',CLOSE=M+'END';const b0=body.indexOf(OPEN),b1=b0<0?-1:body.indexOf(CLOSE,b0);if(b0<0||b1<0){console.error('task body carries no '+OPEN+'/'+CLOSE+' block');process.exit(1)}const ids=['AC-957','AC-958','AC-959','AC-960','AC-961','AC-962','AC-963','AC-964','AC-965','AC-966','AC-968','AC-972','AC-985'];const rows=body.slice(b0+OPEN.length,b1).split(String.fromCharCode(10)).map(s=>s.trim()).filter(s=>s&&s[0]!=='#');import(pathToFileURL(path.join(root,'packages/quay/src/domain/gate-run-options.ts')).href).then(gro=>{const bad=[];if(rows.length!==ids.length)bad.push('expected '+ids.length+' measurement rows, found '+rows.length);const seen=new Map();for(const r of rows){const c=r.split(/\s+/);if(c.length!==3){bad.push('row is not id/measuredMs/declaredMs: '+r);continue}const id=c[0],measured=Number(c[1]),declared=Number(c[2]);if(seen.has(id))bad.push(id+': duplicate measurement row');seen.set(id,declared);if(!(Number.isFinite(measured)&&measured>0))bad.push(id+': measured wall time is not a positive ms reading ('+c[1]+')');if(!(Number.isInteger(declared)&&declared>0))bad.push(id+': declared timeoutMs is not a positive integer ('+c[2]+')');else{if(declared<=measured)bad.push(id+': declared '+declared+'ms does not exceed its measured '+measured+'ms');if(declared===gro.DEFAULT_ACCEPTANCE_TIMEOUT_MS)bad.push(id+': declared value is the '+gro.DEFAULT_ACCEPTANCE_TIMEOUT_MS+'ms default, not a measurement')}}for(const id of ids)if(!seen.has(id))bad.push(id+': no measurement row');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({rows:rows.length}))}).catch(e=>{console.error(String(e&&e.message||e));process.exit(1)})"`

## DoD

- [x] 上面 4 条 AC 实跑通过，且命令与输出逐条贴进「实现轮读数」；AC-985 在 goal store 侧被独立判为 pass（`goal gate AC-985 --json` 的 verdict，或 `.quay/gate-events.jsonl` 里 `item_id=AC-985` 的新条目）。
- [x] 每个 `timeoutMs` 的取值都能追到一条实测：`AC985-MEASUREMENTS` 块 13 行齐备，验证轮至少重测最慢的两条，重测值仍满足 `declaredMs > measuredMs`，并在读数里写出所用 margin 与理由。
- [x] 13 条记录一律经 goal store 自身写手落盘（`quay goal write <id> --timeout-ms <ms>`，一条 `goals: AC-<id> field:timeoutMs by cli:…` 提交），并用 `goal get` 读回确认字段在盘上；⛔ 不手改 `goals/*.md`，⛔ 不新建与判据并行的脚本或测试（AC-985 自己就是这条不变式的生产判定器，再写一个 unit test 是第二套机制）。
- [x] 若实现轮选择**另一条路**（收紧 AC-985 的谓词、只认 `criterion:` 字段而不是整段 frontmatter），必须在读数里写清：改后 `checked` 仍 ≥ 11（不得从 13 张变成 0 张）、第 3 条负控制仍通过、以及为什么不保留 AC-968 / AC-985 的声明。⛔ 默认路线是补记录，不是改判据。
- [x] 范围纪律：本任务只补这 13 条记录，⛔ 不顺手把判据扩到全部 GOAL-918 AC（AC-970 也死在同一个外框上是观察项，扩大判据范围是另一条裁定）。

## Touches

- `goals/AC-957-exec-profile-近-72h-三项目原始日志分阶段-p50-p95-landed-tasks-h-retry-s.md`
- `goals/AC-958-dispatch-gap-slot-释放-派发延迟-50s-轮询-分支-touches-阻塞分解.md`
- `goals/AC-959-selector-fastpath-单候选-确定性-override-快路-正确-repo-root-与-replay.md`
- `goals/AC-960-early-gate-ratchet-import-边界前移并用-ac230-形态做真实历史双向复现.md`
- `goals/AC-961-prompt-compact-机械化-driver-prompt-与-retry-packet-缩短上下文但保留失败证据.md`
- `goals/AC-962-event-dispatch-事件唤醒派发并保留有界轮询-fallback.md`
- `goals/AC-963-shell-bench-bash-dash-direct-exec-实测-按调用点决策且不做全局替换.md`
- `goals/AC-964-suite-parallel-shard-并行与-base-candidate-config-绑定证据.md`
- `goals/AC-965-fleet-concurrency-多项目-worker-subagent-tool-test-逐级扫描-cpu-ram.md`
- `goals/AC-966-meta-incremental-finding-fingerprint-增量扫描与跨轮去重.md`
- `goals/AC-968-goal-918-的主指标必须在生产载体上被测量-完整验收后-landed-tasks-h-的-a-b-读数-boots.md`
- `goals/AC-972-goal-918-的主指标载体必须由-机制-周期产出-loop-routines-中有一条其-trigger-spec.md`
- `goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md`
- `tasks/gap-goal918-ac-record-timeoutms.md`

**Touches 不含测试文件的理由**：本任务不改任何可执行代码（13 份 goal 记录 + 自己的任务体），不变式的判定器已经存在且就是 AC-985 的 criterion；再写一个 unit test 会把同一条不变式变成两套机制（DoD 已明令禁止）。判据本身能否取假由第 3 条 AC 的负控制承担。