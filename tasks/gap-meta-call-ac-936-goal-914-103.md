---
id: gap-meta-call-ac-936-goal-914-103
title: AC-936 的证据只能由人在主检出产生：GOAL-914 的收尾停在一次人工写动作上，103 轮未裁定
status: ready
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Finding
AC-936 要求主检出 `.quay/goal-requests.jsonl` 里存在一条被 driver 消费的终态请求行；该载体目前不存在，且只有人（或 manager）能在主检出写它——worker 的写守卫禁止把主检出当写目标，goal-driver 把该 AC 判为 world-gated 不派活。三种消解方式代价完全不同，必须由人选定：(1) 人跑一次真实请求；(2) 让 goal-driver 自产请求；(3) 放宽判据接受 worktree 证据。

**要人裁决的是什么**：AC-936 的证据只能由人在主检出产生：GOAL-914 的收尾停在一次人工写动作上，103 轮未裁定
**选项与代价**：① 人工/manager 在主检出执行 `node --experimental-strip-types packages/quay/bin/quay.ts goal request GOAL-914 AC-936 --reason '<why now>'`，下一轮 goal-driver 消费后判据转绿。代价=一次性人工动作（可逆），证据仍来自外部真实请求。② 让 goal-driver 在世界门控时自己提交一条请求。代价=此后 `.quay/goal-requests.jsonl` 分不清真外部请求与自产请求，AC-936 永久失去取假能力（硬规则 4：结构上不可能取假的量不是测量），不可自愈，只能靠人事后重造载体与判据。③ 放宽 AC-936 判据、接受任务 worktree 内的一次性证据。代价=直接撤回 AC-938 / AC-941 刚建立的『绿必须来自落地后的生产写入』纪律。
**为什么机器不能自决**：机械读数：`criteria` 中 AC-936 `status=active`、`verdict=fail`、`reason="acceptance failed (exit 1) — no goal-requests ledger"`，是 GOAL-914 十一条 AC 里唯一未达成的一条（其余全部 verdict=pass）；`timeSeries` 的 `goal:AC-936:verdict` 为 `count=103, crossed=true, value="fail"`，即同一失败已连续 103 轮；`drivers.goal.running=true`（`staleSecs=231`），所以这不是驱动停摆，而是判据自身停在一个只有人能填的载体上。机器不能自决的原因：三个选项的差别不是实现选择，而是『这条判据还要不要能取假』——②③ 都会让 AC-936 的证据失去取假能力，而 AC-938/AC-941 存在的目的正是杜绝这一类证据。该裁定此前已作为 parked 的 `meta-human-call` 任务（`tasks/gap-meta-call-ac-936-needs-a-human-run-goal-request-in.md`）立案过，但停在 `todo` 而非 `needs-human` 面，103 轮无人消费；本次把它重新落到人能看到的裁定面上，不重复其内容。
**若机器自行选错，什么难以撤销**：选 ② 后主检出请求台账永久分不清真外部请求与 driver 自产的请求，AC-936 及其下游证据从此结构上不可能取假，且污染不会自愈（只能重造载体与判据）；选 ③ 后 AC-938/AC-941 建立的『生产载体』纪律被同一份判据自己撤回，此后任何 worktree 一次性证据都可再被当作绿；选 ① 代价最小且完全可逆，但需要一次人工执行。
**实测依据**：`criteria` = [{"id":"AC-934","title":"立案生命周期：spawn→filed/not-filed 的可核实终态","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const fs=require('fs');const p='.quay/goal-filing.jsonl';if(!fs.existsSync(p)){console.error('no goal-filing ledger');process.exit(1)};const rows=fs.readFileSync(p,'utf8').split('\\n').filter(Boolean).map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(Boolean);const spawned=rows.filter(r=>r.state==='spawned');const term=new Set(rows.filter(r=>r.state==='filed'||r.state==='not-filed').map(r=>r.requestId));const open=spawned.filter(r=>!term.has(r.requestId));const filed=rows.filter(r=>r.state==='filed');if(spawned.length<1||filed.length<1||open.length>0){console.error(JSON.stringify({spawned:spawned.length,filed:filed.length,open:open.length}));process.exit(1)};console.log(JSON.stringify({spawned:spawned.length,filed:filed.length,open:0}));\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-935","title":"下一步投影：每个 active GOAL 一行 owner/action，并有 goal next 读面","goal":"GOAL-914","status":"achieved","criterion":"node --experimental-strip-types packages/quay/bin/quay.ts goal next --root . --json","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-936","title":"goal request 队列：提交、消费、幂等","goal":"GOAL-914","status":"active","criterion":"node -e \"const fs=require('fs');const p='.quay/goal-requests.jsonl';if(!fs.existsSync(p)){console.error('no goal-requests ledger');process.exit(1)};const rows=fs.readFileSync(p,'utf8').split('\\n').filter(Boolean).map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(Boolean);const done=rows.filter(r=>r.state==='accepted'||r.state==='refused'||r.state==='not-evaluated');if(done.length<1){console.error(JSON.stringify({rows:rows.length,consumed:0}));process.exit(1)};const ids=done.map(r=>r.requestId);if(new Set(ids).size!==ids.length){console.error('duplicate terminal outcomes for the same requestId');process.exit(1)};if(!done.every(r=>typeof r.consumedAt==='string'&&r.consumedAt.length>0)){console.error('missing consumedAt');process.exit(1)};console.log(JSON.stringify({rows:rows.length,consumed:done.length,last:done[done.length-1].requestId}));\"","verdict":"fail","reason":"acceptance failed (exit 1) — no goal-requests ledger","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-937","title":"端到端：driver 自己立案的任务落地并使本 AC 机械翻 achieved","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const fs=require('fs');const rootRe=/^tasks$/;const names=fs.readdirSync('.').filter(n=>rootRe.test(n));if(names.length!==1){console.error('tasks dir missing');process.exit(1)};const p='.quay/goal-filing.jsonl';if(!fs.existsSync(p)){console.error('no goal-filing ledger');process.exit(1)};const rows=fs.readFileSync(p,'utf8').split('\\n').filter(Boolean).map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(Boolean);const filed=rows.filter(r=>r.state==='filed'&&r.ac==='AC-937');if(filed.length<1){console.error('no driver-filed task for AC-937');process.exit(1)};const fileRe=/^tasks\\/[^/]+\\.md$/;const taskFiles=fs.readdirSync('tasks').map(f=>'tasks/'+f).filter(p=>fileRe.test(p));const landed=taskFiles.some(p=>{const t=fs.readFileSync(p,'utf8');return /^goal_ac:\\s*AC-937\\s*$/m.test(t)&&/^status:\\s*done\\s*$/m.test(t)});if(!landed){console.error('driver-filed task for AC-937 not done');process.exit(1)};console.log(JSON.stringify({filed:filed.length,landed:true}));\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-938","title":"AC-934 的绿必须来自工作区树上真实存在的台账写入代码，而不是任务 worktree 一次证据跑留下的静态文件","goal":"GOAL-914","status":"achieved","criterion":"node --experimental-strip-types --input-type=module -e \"import fs from 'node:fs'; import { reconcileGoalFiling } from './plugin/scripts/goal-driver.ts'; if (typeof reconcileGoalFiling !== 'function') { console.error('workspace goal-driver has no ledger writer'); process.exit(1) } const rows = fs.readFileSync('.quay/goal-filing.jsonl','utf8').split('\\n').filter(Boolean).map(s=>JSON.parse(s)); const term = rows.filter(r=>r.state==='filed'||r.state==='not-filed'); if (term.length < 1) { console.error('no terminal goal-filing row'); process.exit(1) } console.log(JSON.stringify({writer:'present',terminal:term.length}));\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":["AC-934"],"supersededBy":[]},{"id":"AC-939","title":"端到端 AC 必须绑定 goal-filing 台账自己记下的 taskId，而不是任意带 goal_ac: AC-937 的任务","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const fs=require('fs');const p='.quay/goal-filing.jsonl';if(!fs.existsSync(p)){console.error('no goal-filing ledger');process.exit(1)};const rows=fs.readFileSync(p,'utf8').split('\\n').filter(Boolean).map(s=>{try{return JSON.parse(s)}catch{return null}}).filter(Boolean);const filed=rows.filter(r=>r.state==='filed'&&r.ac==='AC-937');if(filed.length<1){console.error('no filed row for AC-937');process.exit(1)};const ids=[...new Set(filed.map(r=>r.taskId).filter(v=>typeof v==='string'&&v))];if(ids.length<1){console.error('filed rows carry no taskId');process.exit(1)};const pending=ids.filter(id=>{const f='tasks/'+id+'.md';if(!fs.existsSync(f))return true;const t=fs.readFileSync(f,'utf8');return !(/^goal_ac:\\s*AC-937\\s*$/m.test(t)&&/^status:\\s*done\\s*$/m.test(t))});if(pending.length>0){console.error(JSON.stringify({filedTaskIds:ids,pending}));process.exit(1)};console.log(JSON.stringify({filedTaskIds:ids,allDone:true}));\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":["AC-937"],"supersededBy":[]},{"id":"AC-940","title":"GOAL-914 的退出条件不得被「AC-934 绿 ∧ AC-938 红」这一自相矛盾的组合满足","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const fs=require('fs');const files=fs.readdirSync('goals');const st=(id)=>{const f=files.find(n=>n.startsWith(id+'-'));if(!f)return null;const m=fs.readFileSync('goals/'+f,'utf8').match(/^status:\\s*(\\S+)\\s*$/m);return m?m[1]:'unknown'};const a=st('AC-934'),b=st('AC-938');if(a===null||b===null){console.error('AC record missing');process.exit(2)};if(a==='achieved'&&b!=='achieved'){console.error(JSON.stringify({AC934:a,AC938:b,contradiction:'achieved AC whose evidence AC is red'}));process.exit(1)};console.log(JSON.stringify({AC934:a,AC938:b}))\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-941","title":"AC-938 的绿必须由落地后的生产写入产生：台账终态行不得早于 reconcileGoalFiling 的落地提交","goal":"GOAL-914","status":"achieved","criterion":"node --experimental-strip-types --input-type=module -e \"import fs from 'node:fs'; import { execSync } from 'node:child_process'; const mod = await import('./plugin/scripts/goal-driver.ts'); if (typeof mod.reconcileGoalFiling !== 'function') { console.error('workspace goal-driver has no ledger writer'); process.exit(1); } const rows = fs.readFileSync('.quay/goal-filing.jsonl','utf8').split('\\n').filter(Boolean).map(s=>JSON.parse(s)); const term = rows.filter(r=>r.state==='filed'||r.state==='not-filed'); if (term.length < 1) { console.error('no terminal goal-filing row'); process.exit(1); } const log = execSync('git log --format=%cI -S reconcileGoalFiling -- plugin/scripts/goal-driver.ts',{encoding:'utf8'}).trim().split('\\n').filter(Boolean); const land = log.length ? Date.parse(log[log.length-1]) : NaN; if (!Number.isFinite(land)) { console.error('writer symbol not yet committed to the workspace tree'); process.exit(1); } const fresh = term.filter(r=>Number.isFinite(Date.parse(r.at)) && Date.parse(r.at) > land); if (fresh.length < 1) { console.error(JSON.stringify({landedAt:new Date(land).toISOString(), terminal:term.map(r=>r.at)})); process.exit(1); } console.log(JSON.stringify({landedAt:new Date(land).toISOString(), fresh: fresh.length}));\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-942","title":"GOAL-914 的立案任务链不得停在一条「unpark 检查已通过却仍是 PARKED」的任务后面","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const{execSync}=require('child_process');const fs=require('fs');const r=JSON.parse(execSync('node --experimental-strip-types plugin/scripts/needs-human-parking-recheck.ts --root . --json',{encoding:'utf8'}));const ids=((r.parked&&r.parked.entries)||[]).map(e=>e.id);const bad=ids.filter(id=>{const f='tasks/'+id+'.md';if(!fs.existsSync(f))return false;return /^goal_ac:\\s*AC-/m.test(fs.readFileSync(f,'utf8'))});if(bad.length>0){console.error('goal-linked tasks are unpark-passed yet still parked: '+bad.join(','));process.exit(1)}console.log(JSON.stringify({unparkPassed:ids.length,goalLinkedStuck:0}))\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-943","title":"goal next 的每一行必须携带「该 AC 已连续多少轮未变」，且长期未变的行不得继续以 wait 呈现","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const{execSync}=require('child_process');const rows=JSON.parse(execSync('node --experimental-strip-types packages/quay/bin/quay.ts goal next --root . --json',{encoding:'utf8',stdio:['ignore','pipe','ignore']}));if(!Array.isArray(rows)||rows.length<1){console.error('goal next returned no rows array');process.exit(1)}const noField=rows.filter(r=>typeof r.unchangedRounds!=='number');if(noField.length>0){console.error('rows without a numeric unchangedRounds: '+noField.map(r=>r.goal+'/'+r.ac).join(','));process.exit(1)}const stillWaiting=rows.filter(r=>r.unchangedRounds>=8&&r.action&&r.action.kind==='wait');if(stillWaiting.length>0){console.error('persistently waiting rows not escalated: '+stillWaiting.map(r=>r.goal+'/'+r.ac+'@'+r.unchangedRounds).join(','));process.exit(1)}console.log(JSON.stringify({rows:rows.length,maxUnchangedRounds:Math.max(...rows.map(r=>r.unchangedRounds))}))\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]},{"id":"AC-945","title":"请求消费半边的每轮活性：生产 round fact 必须携带已测的 goal-ring.requests，而不是靠一次性静态台账","goal":"GOAL-914","status":"achieved","criterion":"node -e \"const fs=require('fs');const L=fs.readFileSync('.quay/goal-round.jsonl','utf8').split('\\n').filter(Boolean);if(!L.length){console.error('no goal-round records');process.exit(1)}const usable=(j)=>{if(!j||typeof j!=='object')return false;const ring=(j.facts||[]).find(f=>f&&f.name==='goal-ring');const v=ring&&ring.value;const hasData=!!(v&&typeof v==='object'&&(Array.isArray(v.criteria)||(v.requests&&typeof v.requests==='object')));return !j.stopped_mid_round||hasData};let pick=null;for(let i=L.length-1;i>=0;i--){let j;try{j=JSON.parse(L[i])}catch(e){continue}if(usable(j)){pick=j;break}}if(!pick){console.error('no completed goal-round to read');process.exit(1)}const ring=(pick.facts||[]).find(f=>f&&f.name==='goal-ring');const r=ring&&ring.value&&ring.value.requests;if(!r||typeof r!=='object'){console.error('no request-consumer reading in the last completed round (round '+pick.round+')');process.exit(1)}if(r.evaluated!==true){console.error('consumer not measured: '+JSON.stringify({evaluated:r.evaluated,cause:r.cause}));process.exit(1)}if(Array.isArray(r.errors)&&r.errors.length>0){console.error('consumer errors: '+JSON.stringify(r.errors));process.exit(1)}console.log(JSON.stringify({evaluated:r.evaluated,openBefore:r.openBefore,appended:r.appended}))\"","verdict":"pass","reason":"acceptance passed (exit 0)","cause":null,"supersedes":[],"supersededBy":[]}]（meta-driver 机械采集于 2026-11-07T05:37:09Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `goals/GOAL-914-goal-driver-自驱闭环-立案生命周期-下一步投影与请求消费-quay-native.md`：「结果是：goal 的推进仍然依赖人读 round fact、人写任务、人恢复卡住的任务。」
- `docs/evidence/2026-11-06-goal-request-queue.md`：「它由第一个真正调用该动词的人创建。worker 的写守卫禁止把主检出路径当作写目标」

## Worker Reading (2026-11-07) — 本任务要的东西 worker 产不出来

### 1. 现场读数（直接量，2026-11-07T06:2xZ 采集）

| 读数 | 取值 | 采集方式 |
|---|---|---|
| 主检出 `.quay/goal-requests.jsonl` | **不存在** | `ls` |
| AC-936 判据（§Finding 里的 criterion 逐字复跑，cwd=本任务 worktree） | `exit 1`，`no goal-requests ledger` | 逐字复跑 |
| 同一判据的**正控**（临时目录放一条带 `consumedAt` 的终态行） | `exit 0`，`{"rows":1,"consumed":1,"last":"r1"}` | 同一段脚本换 cwd |
| `goals/GOAL-915-*.md` | `status: draft` | frontmatter |
| `goals/AC-944-*.md` | `status: draft` | frontmatter |
| `quay goal next --root . --json` | 唯一一行 = `{goal:"GOAL-914", ac:"AC-936", gapState:"world-gated", owner:"human", action.kind:"ask-human", unchangedRounds:47, escalated:true}` | 同命令 |

两个方向都跑过（硬规则 2）⇒ 判据**不是空转的**，它只是还没有输入。

### 2. 为什么本 worker 消不掉它（2026-11-07 当时成立）

AC1 要的是「人选定 ①②③ 之一」。①②③ 的差别不是实现选择，而是『这条判据还要不要能取假』；
选项 ① 还要求写入主检出，而 worker 的写守卫逐字禁止把主检出当写目标。⛔ 2026-11-07 那轮未勾任何 AC/DoD 框，
没有替人选边、没有改判据、没有改 goal-driver 的世界门控分支。

### 3. 同一份裁定当时有 4 个载体（本 worker 直接计数）

1. `quay goal next` 每轮机械产出的 `ask-human` 行（`owner:"human"`, `escalated:true`）——**唯一每轮重算、且不经 status 写路径的入口**；
2. `goals/GOAL-915-*.md` + `goals/AC-944-*.md`（draft，`/goal?status=draft` 面；其 origin 自己写着「⛔ 不是再造一条同形任务」）；
3. `tasks/gap-meta-call-ac-936-needs-a-human-run-goal-request-in.md`（`todo` + 行首 `PARKED`）；
4. 本任务。

⇒ 当时处置：把本任务停在 **PARKED**（不再进派发池），把裁定面指回 1 + 2，⛔ 不新建第 5 份长文。

### 4. 解除条件（只读、可直接跑）

三个选项里任一条落地即应解除停放：GOAL-915 离开 `draft`（人已裁定），或主检出台账里出现了被消费的终态行（选项 ① 已执行）。

- **unpark 检查（只读、可直接跑）**：`node -e "const fs=require('fs');const g=fs.readdirSync('goals').find(n=>/^GOAL-915-/.test(n));let ruled=false;if(g){const m=fs.readFileSync('goals/'+g,'utf8').match(/^status:\s*(\S+)\s*$/m);ruled=!!m&&m[1]!=='draft'}let consumed=0;const p='.quay/goal-requests.jsonl';if(fs.existsSync(p)){consumed=fs.readFileSync(p,'utf8').split('\n').filter(Boolean).map(s=>{try{return JSON.parse(s)}catch(e){return null}}).filter(r=>r&&['accepted','refused','not-evaluated'].includes(r.state)&&typeof r.consumedAt==='string'&&r.consumedAt).length}console.log(JSON.stringify({ruled,consumed}));process.exit(ruled||consumed>0?0:1)"`

2026-11-07 复查：真状态 = `{"ruled":false,"consumed":0}` / exit 1（停放成立）；GOAL-915 `status: active` = exit 0；
台账含一条 `consumedAt` 终态行 = exit 0。该命令只读，每轮复跑安全。

### 5. 记录边界（硬规则 4b / 4c）

上表每一项都取自生产载体（主检出文件系统 / goal 记录 / `goal next`），不是 fixture；「4 个载体」是 `ls` + `grep` 的直接计数。

## 裁定已落地与逐条验收（2026-12-11 worker 复核）

**解除条件 #4 的那个只读检查现在 exit 0**：`{"ruled":false,"consumed":1}` —— 主检出台账里出现了带
`consumedAt` 的终态行，即**选项 ① 已由人执行并已被 goal-driver 消费**。所以本任务不再需要停放：
它的两条 AC 现在都能对着生产载体逐条核，而不是对着一次「已回答」。

### A. 人的裁定（2026-12-11，选项 ①）

**人选定 ①**：由人在主检出提交一次**真实**请求，保留 AC-936 判据的取假能力。⛔ 未选 ②（driver 自产请求 ⇒
台账此后分不清真外部请求与自产请求，AC-936 永久失去取假能力）；⛔ 未选 ③（放宽判据接受 worktree 证据 ⇒
撤回 AC-938 / AC-941 建立的生产载体纪律）。
裁定原文与可核执行记录的唯一正本 = `tasks/gap-meta-call-ac-936-goal-914.md` 的 `## 人的裁定`（已 `done`、已在 develop）。
⛔ 本节只是**指针 + 验收读数**，不是第 5 份长文（遵守 §3 的载体簿记判断）。

### B. 逐条验收读数（全部取自生产载体，`cwd=/data/home/yale/work/quay`）

**AC1 — 人作出选择，并已写进可被后续读到的正本**

```
$ grep -n '^## 人的裁定' tasks/gap-meta-call-ac-936-goal-914.md
⇒ 命中（裁定原文所在行）；同一文件 `## Acceptance Criteria` 段两条均 `- [x]`、`status: done`

$ git show develop:tasks/gap-meta-call-ac-936-goal-914.md | grep -m1 '^status:'
status: done

$ head -1 .quay/goal-requests.jsonl
{"state":"submitted","requestId":"GOAL-914|AC-936|8b260f7720be0ed9","goal":"GOAL-914","ac":"AC-936",
 "reason":"human ruling 2026-12-11: option ① — re-evaluate AC-936 against a genuine request, …",
 "at":"2026-12-11T15:22:08.863Z"}
```

⇒ 选择既是**人写的**（载体由人在主检出创建，⛔ 不是任何 worker/worktree 造出来的），也已落在正本里；
本任务体也据此补了本节（`本任务体` 那一臂）。

**AC2 — 依该选择产生的后续工作已落地（不是「已回答」本身）**

```
$ git merge-base --is-ancestor 381699305 develop && echo YES      # 裁定落地提交已在 develop
YES

$ node -e '<AC-936 criterion 逐字>'            # cwd=/data/yale/work/quay（主检出 = 生产载体）
{"rows":2,"consumed":1,"last":"GOAL-914|AC-936|8b260f7720be0ed9"}            exit=0

$ .quay/goal-round.jsonl → round 5 的 facts[goal-ring].value.requests
{"evaluated":true,"cause":null,"openBefore":1,"openAfter":0,"appended":1,
 "settled":[{"requestId":"GOAL-914|AC-936|8b260f7720be0ed9","state":"refused",
             "verdict":"fail","detail":"acceptance failed (exit 1) — {\"rows\":1,\"consumed\":0}"}]}

$ grep -A4 'statusLog:' goals/AC-936-*.md
{at: 2026-12-11T15:40:02.575Z, from: active, to: achieved, actor: goal-driver, reason: "I2: criterion pass"}
```

⛔ `refused` 不是「AC-936 不成立」：那一刻载体上只有 1 行、0 条终态 ⇒ 判据如实判红；**是那条终态行自身落地**
使 `rows=2 / consumed=1 / consumedAt 非空 / requestId 不重复` 成立 ⇒ 判据转绿、goal 记录 `active→achieved`。
这正是 AC-941 要的形状（绿由落地后的生产写入产生），不是 2026-11-07 那轮担心的「worktree 一次性证据」。

**DoD1 — 裁定记录在可被后续读到的正本里（不是只在对话里）**

- `tasks/gap-meta-call-ac-936-goal-914.md` `## 人的裁定`（`develop` 上 status: done）
- `goals/GOAL-914-*.md` 第 22 行起的就地标注
- `docs/evidence/2026-11-06-goal-request-queue.md` §「2026-12-11 续读」
- 以上三者均由提交 `381699305` 落在 **develop**（`git merge-base --is-ancestor 381699305 develop` ⇒ YES）

**DoD2 — 两条互相矛盾的立场，落败方已被就地标注**

| 立场 | 处置 | 复核命令 |
|---|---|---|
| `goals/GOAL-914-*.md` §命题「人恢复卡住的任务」 | **落败半句**，第 22 行就地标注「依赖人在此是设计，不是债务」 | `grep -c '2026-12-11 人的裁定' goals/GOAL-914-*.md` ⇒ **1** |
| `docs/evidence/2026-11-06-goal-request-queue.md`「载体此刻不存在」 | 机制主张**胜出**；日期化读数续读为已被生产读数取代，并与上一行互指 | `grep -c '2026-12-11 续读' docs/evidence/2026-11-06-goal-request-queue.md` ⇒ **1** |

负控（硬规则 2 的另一半）：`grep -c '选项 ②被采纳'` 两文件均 = **0** ⇒ 上面的命中确实是被标注的那两处，不是别处的巧合。

### C. 本 worker 的边界

本轮**只做验收与簿记**：复核生产读数、把裁定指针补进本任务体、勾 AC/DoD。
⛔ 没有替人选项（① 是人在 2026-12-11 选的）、⛔ 没碰 `.quay/goal-requests.jsonl`（gitignored 生产载体）、
⛔ 没改 goal-driver、⛔ 没改任何 `goals/AC-*` 的判据。

## Acceptance Criteria
- [x] 人在上述选项中作出选择，并把选择写进本任务体（或以 DIR 记录该裁定）——2026-12-11 人选 **①**；正本 = `tasks/gap-meta-call-ac-936-goal-914.md` `## 人的裁定`（develop, done）+ `goals/GOAL-914-*.md` 就地标注 + 主检出台账 `submitted` 行的 reason 逐字写着 `human ruling 2026-12-11: option ①`；本节 B/AC1 与 AC2 两段给出可复跑的读取命令与取值。
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）——选项 ① 的请求 `GOAL-914|AC-936|8b260f7720be0ed9` 已被 goal-driver 于 round 5 消费（`openBefore:1 → openAfter:0, appended:1`），终态行 `consumedAt=2026-12-11T15:35:55.688Z`，`goals/AC-936-*.md` statusLog 记 `active→achieved, actor=goal-driver, reason="I2: criterion pass"`（2026-12-11T15:40:02.575Z）；主检出逐字复跑 AC-936 criterion 得 `{"rows":2,"consumed":1,…}` exit 0。

## Definition of Done
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中——三处 tracked 正本（`tasks/gap-meta-call-ac-936-goal-914.md`、`goals/GOAL-914-*.md`、`docs/evidence/2026-11-06-goal-request-queue.md`）由提交 `381699305` 落在 develop（`git merge-base --is-ancestor 381699305 develop` ⇒ YES），不是会话记录。
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突——`goals/GOAL-914-*.md:22` 标注「人恢复卡住的任务」这半句落败；`docs/evidence/2026-11-06-goal-request-queue.md` §续读标注机制主张胜出并给出生产读数；两处互为指针。复核：两个 `grep -c` 各 = 1，负控 `选项 ②被采纳` = 0。

## Dark Axis（ADR-007）
该轴仍暗,理由:本轮只做验收与簿记——改的是任务体（`tasks/gap-meta-call-ac-936-goal-914-103.md`）与读数复核，未改 `packages/`、未改依赖、未改模块结构，L_D/L_G 无本任务可归因的结构读数；人有裁定废弃了选项 ②（那条才会改 goal-driver 生产代码），届时另采结构读数。

## Touches
- `goals/GOAL-914-goal-driver-自驱闭环-立案生命周期-下一步投影与请求消费-quay-native.md`
- `tasks/gap-meta-call-ac-936-needs-a-human-run-goal-request-in.md`
- `tasks/gap-meta-call-ac-936-goal-914-103.md`

## Blocker

**2026-11-07T06:25:29.519Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：9fc88f18-0869-4210-baae-9157a394f958
- **已被 2026-12-11 复核取代**：人的裁定（选项 ①）已执行并被 goal-driver 消费，四条 AC/DoD 现在都对着生产载体成立，见 §「裁定已落地与逐条验收」。
