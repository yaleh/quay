---
id: gap-goal927-ac-record-timeoutms
title: AC-1057 仍红：GOAL-927 六条 AC 记录全缺 record timeoutMs，activation 臂实测 87s 被
  60000ms 默认期限杀成 not-evaluated
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1057
---
## Finding

本轮逐字读数（2026-12-25，主检出 `/data/home/yale/work/quay`，分支 `author`）。GOAL-927 是 `branch: true` 的 goal ⇒ 判据 cwd 由 `packages/quay/src/core/goal-store-criterion-address.ts::resolveCriterionRoot` 按分支派生成 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（实测该 worktree 存在、detached 于 `7cab6e7f5`）。

**一、判据自己的读数**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1057 --dry-run --json --root .`
⇒ `verdict=fail`、exit 1、`timeoutMs=60000`（默认档）、`durationMs=37`，reason 逐字点名 `AC-1052,AC-1053,AC-1054,AC-1055,AC-1056,AC-1057`。
`goal get <id> --json --store` 对这六条一律读不到 `timeoutMs` 字段（`undefined`）。⇒ GOAL-927 六条 AC 全部缺 record 期限，**包括 AC-1057 自己**（它的谓词把自身也算进 `checked`）。

**二、这个缺口有真实代价，不是形式问题**（同一轮、同一 evaluationRoot 的对照）：

| AC | 默认期限下的 verdict | timeoutMs | durationMs |
|---|---|---|---|
| AC-1052 | pass | 60000 | 2226 |
| AC-1053 | pass | 60000 | 2160 |
| AC-1054 | **not-evaluated (cause=timeout)** | 60000 | 60062 |
| AC-1055 | pass | 60000 | 5292 |
| AC-1056 | fail | 60000 | 56 |
| AC-1057 | fail | 60000 | 37 |

AC-1054 的 reason 逐字：`not-evaluated (timeout): acceptance timed out after 60000ms (killed) — set the record's \`timeoutMs\` or QUAY_ACCEPTANCE_TIMEOUT_MS`。
**同一条 criterion 在显式放宽到 `--timeout 600000` 时：`verdict=pass`、`durationMs=86947`** ⇒ 该臂真的需要 ~87s，被 60s 默认期限砍掉并记成 `not-evaluated`——正是 AC-1054 记录 `origin` 里那条「timeout, count=8」的成因。其余五条现在都能在默认期限内跑完，但 AC-1057 要的是 **every** arm 自带期限，不是「至少最慢那条」。

**三、直接量（绕过门，在 goal 判据 worktree 逐臂跑器）**：`invariant` PASS(14/14) 2.2s、`init` PASS(4/4) 2.3s、`activation` RED(0/15) **111.8–112.3s**、`admission` RED(2/3) 0.6s、`shipped` NOT-EVALUATED(missing-prebuilt) 0.02–0.05s。两处 activation 读数（门内 87s / 裸跑 112s）都记下来：取值必须 **> 87s**，并按各自的 margin 说明理由。
⛔ **陷阱**：在**主检出根**直接跑 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` 24ms 就 exit 1——该脚本只在 `goal/GOAL-927` 上，`develop` 与 `author` 都没有。任何在主检定量出来的「臂成本」都是量错对象（硬规则 4 推论三：只能被缺失路径满足的读数是回声），**不得据此取值**。

**四、机制（已有，不新建）**：`packages/quay/src/domain/gate-run-options.ts` 的 `resolveAcceptanceTimeout` 档位 = record `timeoutMs` > `QUAY_ACCEPTANCE_TIMEOUT_MS` > `DEFAULT_ACCEPTANCE_TIMEOUT_MS`(60000)（实测本机 `QUAY_ACCEPTANCE_TIMEOUT_MS` 未设置）；`packages/quay/src/core/goal-store.ts::goalDriverChildTimeoutMs` 把驱动侧外框派生为 inner + judge + `GOAL_DRIVER_SPAWN_GRACE_MS`(15000)，结构上永不写成可低于 inner 的字面量；`assertValidTimeoutMs` 要求正整数毫秒。
**写面是 `quay goal write <id> --timeout-ms <ms>`**：`packages/quay/src/cli/goal.ts` 的 `STORE_ONLY_WRITE_FLAGS` 收了 `timeout-ms`，并注明 ABI 路由会**静默丢弃**它 ⇒ ⛔ MCP `goal_write` 不能作为声明证据，落地后必须 `goal get` 读回。
同族先例：GOAL-918 的 AC-985 + `tasks/gap-goal918-ac-record-timeoutms.md`(done)；`tasks/gap-meta-goal-record-timeout-coverage.md`(done) 已把 AC-985 的谓词从字面 `node --test` 扩成「结构上 spawn 子进程」，**但作用域仍是 `/^goal: GOAL-918$/m`** ⇒ GOAL-927 是它没覆盖到的兄弟实例（硬规则 5b）。本任务只补 GOAL-927 的六条记录。

**五、两副本约束（本任务最容易做错的一点，实测两副本已分叉）**：AC-1057 的 criterion 以**自己 cwd 的 `goals/`** 为输入，而 branch-mode goal 的 cwd 是那个 detached 判据 worktree ⇒ **只在主检出 `goals/` 里声明不会让它变绿**。实测：主检出 `goals/AC-1057-…md` 是 `status: active`（md5 `87db7cb0`，含 `activatedAt`/`statusLog`/`fidelity`），判据 worktree 里同文件是 `status: draft`（md5 `801636c3`）。
⇒ 声明必须同时落在两处：**主检出副本**（决定 `resolveAcceptanceTimeout` 读到什么，即期限）与 **`goal/GOAL-927` 分支上的副本**（判据真正读的那份）。判据 worktree 由 goal-driver 每轮 `ensureGoalCriterionWorktree` 建/刷到分支 tip，所以分支上落了下一轮自然生效；本轮内验证要么把该 worktree 刷到新 tip，要么在**该分支的临时 worktree** 里跑同一 criterion。

**六、可达性已用已知为真的样本干跑**（硬规则 2 的另一半）：把 `goals/` 拷到临时目录，给六条各插一行 `timeoutMs: 90000`，用同一 criterion 跑 ⇒ `{"checked":6,"missing":0}` exit 0。⇒ 谓词与 `goal write` 产出的行形态对得上、目标态可达，不存在「判据永远绿不了」的结构性问题。

**七、去重 / 粒度（按机制词，不按症状词）**：带 `goal_ac: AC-1057` 的任务为 **0**（任意状态）。机制词 `--timeout-ms` / record timeoutMs 只命中 **done** 任务：`gap-goal918-ac-record-timeoutms`、`gap-meta-ac-985`、`gap-meta-goal-record-timeout-coverage`、`gap-ac908-postmerge-criterion-stale-carrier-and-deadline`、`gap-ac359-criterion-carrier-stale-workerpool-delegation`、`gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks`——作用域分别是 GOAL-918 / AC-985 / 驱动外框，**无一覆盖 GOAL-927 的记录**。`task-granularity-advice.ts --root <主检出>` 对本任务 7 个路径报 `evaluated: true`、`peers: []`、`mentions: []` ⇒ 独立立案，无合并候选。

<!-- dedup-ref --> 另：`tasks/gap-goal927-exit-condition2-matrix-round-binding-uncovered.md`(needs-human) 提议的是给 GOAL-927 增一条 `--bind` 判据，与本任务（给既有六条补期限字段）机制不同，不合并。

## 实现路径（供执行轮）

1. **逐条取值前先量**：在 `goal/GOAL-927` 的临时 worktree（或已刷到 tip 的判据 worktree）里对五臂各跑一次，`date +%s%3N` 前后夹住；activation 至少一次 `--timeout 600000` 下的门内读数。⛔ 不在主检出根量（见 Finding 三）。
2. **写成对**：`quay goal write <id> --timeout-ms <ms> --root <主检出>` 逐条落（每条一个 `goals: AC-<id> field:timeoutMs by cli:…` 提交），读回 `goal get <id> --json --store` 确认字段在盘上；再把同一个 `goals/` 变更落到 `goal/GOAL-927` 分支（该分支上的副本才是判据的输入），并 `git ls-tree`/`git show` 读回。
3. **验收**：填 `AC1057-MEASUREMENTS` 块（六行 `<id> <measuredMs> <declaredMs>`），跑 `## AC` 六条，把命令与输出贴进「实现轮读数」。
4. **取值的 margin 由执行轮负责并写清理由**：声明值必须严格大于本轮实测，且不得等于 60000 默认值；AC-1054 的值必须 > 框架内测到的 86947ms（建议按其倍数并留宿主机负载余量）。⛔ 不把 60000 抄成「实测」。
5. **分叉处理**：生产侧 goal-driver 会继续写主检出的 AC 记录状态/证据；若与分支副本分叉，取分支侧 tip 为准再把 `timeoutMs:` 行重新落齐，⛔ 不为「让合并干净」而丢掉期限行。

测量块（执行轮填写；`#` 开头行不算数据）：

AC1057-MEASUREMENTS-BEGIN
# <AC id> <实测墙钟 ms> <声明的 timeoutMs>
AC1057-MEASUREMENTS-END

## AC

- [ ] AC-1057 的 criterion 在**判据真正使用的那棵树**里 exit 0，且门为该记录解析到的是它自己的声明值而不是 60000 默认值：`node -e "const cp=require('child_process');const root=process.cwd();const CLI=['--experimental-strip-types','packages/quay/bin/quay.ts'];const get=id=>JSON.parse(cp.execFileSync(process.execPath,[...CLI,'goal','get',id,'--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));const r=cp.spawnSync(process.execPath,[...CLI,'goal','gate','AC-1057','--dry-run','--json','--root',root],{cwd:root,encoding:'utf8'});let d;try{d=JSON.parse(r.stdout)}catch(e){console.error('goal gate produced no JSON (exit '+r.status+'): '+String(r.stderr).slice(0,400));process.exit(1)}const declared=get('AC-1057').timeoutMs;const bad=[];if(d.verdict!=='pass')bad.push('verdict='+d.verdict+' cause='+d.cause+' reason='+String(d.reason).slice(0,300));if(!(typeof declared==='number'&&Number.isInteger(declared)&&declared>0))bad.push('AC-1057 record declares no positive integer timeoutMs');else if(d.timeoutMs!==declared)bad.push('gate resolved '+d.timeoutMs+'ms, not the declared '+declared+'ms');else if(declared===60000)bad.push('declared value is the 60000ms default');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({verdict:d.verdict,timeoutMs:d.timeoutMs}))"`
- [ ] AC-1054（activation 臂）不再被判成 `not-evaluated(timeout)`，而是拿到一个真实判决，且其声明值严格大于本次实测耗时：`node -e "const cp=require('child_process');const root=process.cwd();const CLI=['--experimental-strip-types','packages/quay/bin/quay.ts'];const r=cp.spawnSync(process.execPath,[...CLI,'goal','gate','AC-1054','--dry-run','--json','--root',root],{cwd:root,encoding:'utf8'});let d;try{d=JSON.parse(r.stdout)}catch(e){console.error('goal gate produced no JSON (exit '+r.status+'): '+String(r.stderr).slice(0,400));process.exit(1)}const p=(d.event&&d.event.payload)||{};const dur=Number(p.durationMs||0);const bad=[];if(d.cause==='timeout'||d.verdict==='not-evaluated')bad.push('still killed: verdict='+d.verdict+' cause='+d.cause+' durationMs='+Math.round(dur));if(!(dur>0))bad.push('no durationMs reading for the arm');if(!(d.timeoutMs>dur))bad.push('declared '+d.timeoutMs+'ms does not exceed the measured '+Math.round(dur)+'ms');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({verdict:d.verdict,timeoutMs:d.timeoutMs,durationMs:Math.round(dur)}))"`
- [ ] 六条记录各自声明正整数 `timeoutMs`，且 `resolveAcceptanceTimeout` 对每条返回 `source: \"record\"` 与该值（不是 env/default 档）；声明值不得等于 60000 默认值：`node --experimental-strip-types -e "const cp=require('child_process'),path=require('path'),{pathToFileURL}=require('url');const root=process.cwd();const ids=['AC-1052','AC-1053','AC-1054','AC-1055','AC-1056','AC-1057'];const CLI=['--experimental-strip-types','packages/quay/bin/quay.ts'];import(pathToFileURL(path.join(root,'packages/quay/src/domain/gate-run-options.ts')).href).then(m=>{const bad=[],rows=[];for(const id of ids){const d=JSON.parse(cp.execFileSync(process.execPath,[...CLI,'goal','get',id,'--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).timeoutMs;const r=m.resolveAcceptanceTimeout(d);rows.push({id,declared:d===undefined?null:d,source:r.source});if(!(typeof d==='number'&&Number.isInteger(d)&&d>0))bad.push(id+': no positive integer record timeoutMs');else if(r.source!=='record'||r.timeoutMs!==d)bad.push(id+': resolved from '+r.source+' ('+r.timeoutMs+') not the record');else if(d===m.DEFAULT_ACCEPTANCE_TIMEOUT_MS)bad.push(id+': declared value is the '+d+'ms default')}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({rows}))}).catch(e=>{console.error(String(e&&e.message||e));process.exit(1)})"`
- [ ] 负控制（判据能取假，且它的 pass 是真测量）：真实 records 逐字拷贝后 arm A exit 0；再在该副本里删掉 AC-1053 的 `timeoutMs:` 行 ⇒ exit 1 且 stderr **只**点名 AC-1053：`node -e "const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');const root=process.cwd();const crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','get','AC-1057','--json','--store','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion;const mk=()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ac1057-'));fs.cpSync(path.join(root,'goals'),path.join(d,'goals'),{recursive:true});return d};const run=d=>cp.spawnSync('bash',['-c',crit],{cwd:d,encoding:'utf8'});const a=mk();const fa=run(a);fs.rmSync(a,{recursive:true,force:true});if(fa.status!==0){console.error('arm A (the real records copied verbatim) is RED: '+String(fa.stderr||'').trim());process.exit(1)}const b=mk();const target=fs.readdirSync(path.join(b,'goals')).find(f=>/^AC-1053-.*\.md$/.test(f));if(!target){console.error('fixture: AC-1053 record not found in the copy');process.exit(1)}const p=path.join(b,'goals',target);const before=fs.readFileSync(p,'utf8');const after=before.replace(/^timeoutMs: [0-9]+\n/m,'');if(after===before){console.error('fixture: AC-1053 declares no timeoutMs line to strip');process.exit(1)}fs.writeFileSync(p,after);const fb=run(b);fs.rmSync(b,{recursive:true,force:true});const err=String(fb.stderr||'').trim();if(fb.status!==1||!/: AC-1053$/.test(err)||/AC-105[24]/.test(err)){console.error('arm B (AC-1053 timeoutMs stripped) did not name exactly AC-1053: exit '+fb.status+' stderr='+err);process.exit(1)}console.log(JSON.stringify({armA:'green',armB:'red-naming-AC-1053'}))"`
- [ ] 每个声明值都能追到本轮实测：任务体的 `AC1057-MEASUREMENTS` 块里 6 行 `<id> <measuredMs> <declaredMs>` 全部满足 `measuredMs > 0`、`declaredMs > measuredMs`、且 `declaredMs !== DEFAULT_ACCEPTANCE_TIMEOUT_MS`：`node --experimental-strip-types -e "const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');const root=process.cwd();const body=fs.readFileSync('tasks/gap-goal927-ac-record-timeoutms.md','utf8');const O='AC1057-MEASUREMENTS-BEGIN',C='AC1057-MEASUREMENTS-END';const b0=body.indexOf(O),b1=b0<0?-1:body.indexOf(C,b0);if(b0<0||b1<0){console.error('task body carries no '+O+'/'+C+' block');process.exit(1)}const rows=body.slice(b0+O.length,b1).split(String.fromCharCode(10)).map(s=>s.trim()).filter(s=>s&&s[0]!=='#');import(pathToFileURL(path.join(root,'packages/quay/src/domain/gate-run-options.ts')).href).then(g=>{const ids=['AC-1052','AC-1053','AC-1054','AC-1055','AC-1056','AC-1057'];const bad=[],seen=new Map();if(rows.length!==ids.length)bad.push('expected '+ids.length+' measurement rows, found '+rows.length);for(const r of rows){const c=r.split(/\s+/);if(c.length!==3){bad.push('row is not id/measuredMs/declaredMs: '+r);continue}const id=c[0],me=Number(c[1]),de=Number(c[2]);if(seen.has(id))bad.push(id+': duplicate measurement row');seen.set(id,de);if(!(Number.isFinite(me)&&me>0))bad.push(id+': measured wall time is not a positive ms reading ('+c[1]+')');if(!(Number.isInteger(de)&&de>0))bad.push(id+': declared timeoutMs is not a positive integer ('+c[2]+')');else{if(de<=me)bad.push(id+': declared '+de+'ms does not exceed its measured '+me+'ms');if(de===g.DEFAULT_ACCEPTANCE_TIMEOUT_MS)bad.push(id+': declared value is the '+g.DEFAULT_ACCEPTANCE_TIMEOUT_MS+'ms default, not a measurement')}}for(const id of ids)if(!seen.has(id))bad.push(id+': no measurement row');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({rows:rows.length}))}).catch(e=>{console.error(String(e&&e.message||e));process.exit(1)})"`
- [ ] 两副本都带声明：`goal/GOAL-927` 分支上六份记录（判据的真实输入）与主检出 `goals/` 六份记录都各自含 `^timeoutMs: [1-9][0-9]*$` 行：`node -e "const cp=require('child_process'),fs=require('fs');const ids=['AC-1052','AC-1053','AC-1054','AC-1055','AC-1056','AC-1057'];const bad=[];const tree=cp.execFileSync('git',['ls-tree','--name-only','goal/GOAL-927','goals/'],{encoding:'utf8'}).split('\n').filter(Boolean);for(const id of ids){const rel=tree.find(f=>f.startsWith('goals/'+id+'-'));if(!rel){bad.push(id+': no record on goal/GOAL-927');continue}const t=cp.execFileSync('git',['show','goal/GOAL-927:'+rel],{encoding:'utf8'});if(!/^timeoutMs: [1-9][0-9]*$/m.test(t))bad.push(id+': goal/GOAL-927 copy has no timeoutMs line')}for(const id of ids){const rel=fs.readdirSync('goals').find(f=>f.startsWith(id+'-'));if(!rel){bad.push(id+': no record in the main checkout goals/');continue}if(!/^timeoutMs: [1-9][0-9]*$/m.test(fs.readFileSync('goals/'+rel,'utf8')))bad.push(id+': main-checkout copy has no timeoutMs line')}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({branchCopies:ids.length,mainCopies:ids.length}))"`

## DoD

- [ ] 六条记录一律经 goal store 自身写手落盘（`quay goal write <id> --timeout-ms <ms>`，一条 `goals: AC-<id> field:timeoutMs by cli:…` 提交），`goal get <id> --json --store` 逐条读回确认字段在盘上，**且同一个变更落在 `goal/GOAL-927` 分支**并用 `git show goal/GOAL-927:goals/AC-<id>-…` 读回——⛔ 不手改 `goals/*.md`，⛔ 不新建与判据并行的脚本或单测（AC-1057 自己就是这条不变式的判定器，再写一个 unit test 是第二套机制）。
- [ ] 端到端不是 dry-run 的：`quay goal gate AC-1057 --json --root .`（非 `--dry-run`）verdict `pass` 且 `timeoutMs` 等于记录声明值；`quay goal gate AC-1054 --json --root .` 拿到**真实判决**（pass 或 fail，附 `durationMs`）而不是 `not-evaluated(timeout)`；`.quay/gate-events.jsonl` 里 `item_id=AC-1057` 的新条目与该读数一致。命令与输出贴进「实现轮读数」。
- [ ] 取值理由写清：每个 `timeoutMs` 都能追到一条本轮实测（`AC1057-MEASUREMENTS` 六行齐备），最慢的 activation 臂在声明值生效后**重测**一次并写出 `declaredMs > measuredMs` 的余量理由；宿主机 loadavg 一并记下。⛔ 不把 60000 抄成「实测」，⛔ 不在主检出根量臂成本（那里只有 MODULE_NOT_FOUND 的 24ms）。
- [ ] 范围纪律：本任务只补这六条记录的 `timeoutMs` 与自己的任务体。⛔ 不改任何 GOAL-927 的 criterion/expect，⛔ 不扩 AC-1057 的谓词（它是 GOAL-927 作用域的兄弟实例；把 AC-985 的 `/^goal: GOAL-918$/m` 泛化是另一条裁定），⛔ 不碰 `packages/` 产品代码与另外五臂的归因逻辑，⛔ 不为了让门变绿而降低任何验收门槛。
- [ ] 暗轴：正文写出 `L_D`/`L_G` 的说明（本任务只写 goal 记录的期限字段与任务体，不新增/移动模块、不改 import 边 ⇒ 依赖结构读数无信号），并说明判据能否取假由第 4 条 AC 的负控制承担。

## Touches

- goals/AC-1052-完整-git-分支模型由统一只读判据判定-缺基线或无提交不能伪装满足.md
- goals/AC-1053-init-完整成功必然建立-develop-与独立主检出-未授权首个提交时如实未完成.md
- goals/AC-1054-cli-与-mcp-web-的-driver-激活入口统一要求完整分支模型并验证安全修复结果.md
- goals/AC-1055-常驻-driver-在分支模型失效后拒绝新的晋升与派发-修复后可恢复.md
- goals/AC-1056-打包安装入口与真实隔离任务链证明分支模型保证实际交付-证据独立可复核.md
- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- tasks/gap-goal927-ac-record-timeoutms.md

**Touches 不含测试文件的理由**：本任务不改任何可执行代码（六份 goal 记录 + 自己的任务体）。不变式的判定器已经存在且就是 AC-1057 的 criterion；再写一个 unit test 会把同一条不变式变成两套机制（DoD 已明令禁止）。判据能否取假由第 4 条 AC 的负控制承担，可达性已由 Finding 六的已知为真样本干跑证明。
