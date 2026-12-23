---
id: gap-meta-resolveacceptancetimeoutms
title: Re-derive AC-987's declared timeoutMs from its measured cost so AC-1050's
  60% headroom rule holds
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra:
  acceptance: "node -e \"const
    fs=require('fs'),path=require('path'),cp=require('child_process');const
    NL=String.fromCharCode(10);let
    root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-forma\
    t=absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ig\
    nore']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical goal-store
    root unresolvable: '+e.message);process.exit(3)}const
    gd=path.join(root,'goals');if(!fs.existsSync(gd)){console.error('NOT-EVALUA\
    TED: goal store absent at '+gd);process.exit(3)}let rows=[];try{const
    fd=fs.openSync(path.join(root,'.quay','gate-events.jsonl'),'r');const
    st=fs.fstatSync(fd);const len=Math.min(st.size,4194304);const
    b=Buffer.alloc(len);fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);fo\
    r(const l of
    b.toString('utf8').split(NL)){if(l.indexOf('goal')<0)continue;let
    r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate==='goal'&&typeof
    r.item_id==='string'&&r.item_id.indexOf('AC-')===0&&r.payload&&Number.isFin\
    ite(r.payload.durationMs))rows.push(r)}}catch(e){console.error('NOT-EVALUAT\
    ED: gate-event carrier unreadable: '+e.message);process.exit(3)}const
    tail=rows.slice(-400);if(tail.length===0){console.error('NOT-EVALUATED: no
    goal-gate events carrying payload.durationMs in the carrier
    tail');process.exit(3)}const
    mine=tail.filter(r=>r.item_id==='AC-987');if(mine.length===0){console.error\
    ('NOT-EVALUATED: AC-987 has no goal-gate event inside the last 400 goal
    rows, so its cost is unmeasured this round');process.exit(3)}const
    measured=Math.max.apply(null,mine.map(r=>r.payload.durationMs));const
    rec=fs.readdirSync(gd).filter(n=>n.indexOf('AC-987-')===0)[0];if(!rec){cons\
    ole.error('UNMET: goals/ holds no AC-987 record');process.exit(1)}const
    line=fs.readFileSync(path.join(gd,rec),'utf8').split(NL).find(l=>l.indexOf(\
    'timeoutMs:')===0);if(!line){console.error('UNMET: AC-987 declares no
    timeoutMs, so the bound AC-1050 judges is the 60000ms default while its
    measured cost is '+measured.toFixed(0)+'ms');process.exit(1)}const
    bound=Number(line.slice(10).trim());if(!Number.isFinite(bound)||!(bound>0))\
    {console.error('UNMET: AC-987 timeoutMs is not a positive number:
    '+JSON.stringify(line));process.exit(1)}if(!(measured<=bound*0.6)){console.\
    error('UNMET: AC-987 measured '+measured.toFixed(0)+'ms =
    '+(100*measured/bound).toFixed(1)+'% of its declared '+bound+'ms bound
    (AC-1050 requires at most
    60%)');process.exit(1)}if(!(bound<=measured*3)){console.error('UNMET:
    declared bound '+bound+'ms exceeds 3x the measured '+measured.toFixed(0)+'ms
    — that is a vacuous bump, not a calibration');process.exit(1)}const
    g=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-type\
    s',path.join(root,'packages/quay/bin/quay.ts'),'goal','gate','AC-1050','--r\
    oot',root],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});if(g.\
    status!==0){console.error('UNMET: the standing judge AC-1050 still reads red
    (exit '+g.status+'):
    '+String(g.stderr||'').trim().slice(-300));process.exit(1)}console.log(JSON\
    .stringify({measuredMs:Math.round(measured),declaredTimeoutMs:bound,ac1050:\
    'green'}))\""
goal_ac: AC-1050
---
## Finding
AC-1050 is achieved but reads fail: AC-987 measures 56,093ms against a declared timeoutMs of 90,000ms (62.3% > 60%), and AC-987's cost grows with the number of achieved GOAL-918 ACs it re-executes while its declared bound stays fixed — no mechanism re-derives a record's declared bound when measured cost grows.

本轮读数（divergences[2].reason）= `"acceptance failed (exit 1) — UNMET: AC-987 measured 56092.983165ms against a declared timeoutMs of 90000ms (under 40% headroom)"`，采于 2026-12-23T19:03:32Z，由 meta-driver 机械采集。
⚠️ 机制词 `resolveAcceptanceTimeoutMs` 命中【已完成】任务：gap-ac353-goal-store-deadline-resolver-not-kernel.md[done]、gap-ac354-negctl-anchor-symbol-retired.md[done]、gap-ac355-postmerge-reverify-develop-carries-slice.md[done]、gap-criterion-side-effect-unguarded-at-write-and-execution-surface.md[done]、gap-cross-project-replay-verify-goal-timeout-and-anti-drift-fixes-on-claudecodeui-and-quay-fleet.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

**本轮再推导（2026-12-24，worker）**：canonical 载体 `.quay/gate-events.jsonl` 中 AC-987 最近 4 次 goal-gate 读数为 54220 / 54558 / 55531 / 56093 ms（max = 56093ms）。AC-1050 同时约束 `measured ≤ 0.6×bound` 与 `bound ≤ 3×measured` ⇒ bound ∈ [93489, 168279]ms。推导式：`bound = ceil(2 × max(measured) / 10000) × 10000 = 120000ms`（用量 46.7%，headroom 53.3%，2.14× measured）。

写入走 goal store ABI（`quay goal write AC-987 --timeout-ms 120000`），落到两个载体：任务 worktree 的任务分支（随 fan-in 进 develop）与 canonical root（主检出的 `goals/`，AC 判据 `git rev-parse --git-common-dir` 读的那份）。改前 `quay goal gate AC-1050` = fail（AC-987 56093ms / 90000ms = 62.3%，UNMET），改后 = pass。

⛔ 关于「机制」：AC-1050 的 `criterion` 只读 gate-event 与 `goals/*.md`，通篇没有任何写回路；`resolveAcceptanceTimeoutMs` / `resolveAcceptanceTimeout` 只解析 deadline（env > gates timeoutMs > record timeoutMs > 60000 默认），不重推 record 的 `timeoutMs`；`goal-store-sweep.ts` 只把实测 `payload.durationMs` 记进 ledger。即仓库内不存在「按测量成本重推 bound」的机制 ⇒ DoD② 的前件不成立，本任务不新造并行机制，只重推这一条记录。
## Acceptance Criteria
- [x] `node -e "const fs=require('fs'),path=require('path'),cp=require('child_process');const NL=String.fromCharCode(10);let root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical goal-store root unresolvable: '+e.message);process.exit(3)}const gd=path.join(root,'goals');if(!fs.existsSync(gd)){console.error('NOT-EVALUATED: goal store absent at '+gd);process.exit(3)}let rows=[];try{const fd=fs.openSync(path.join(root,'.quay','gate-events.jsonl'),'r');const st=fs.fstatSync(fd);const len=Math.min(st.size,4194304);const b=Buffer.alloc(len);fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);for(const l of b.toString('utf8').split(NL)){if(l.indexOf('goal')<0)continue;let r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate==='goal'&&typeof r.item_id==='string'&&r.item_id.indexOf('AC-')===0&&r.payload&&Number.isFinite(r.payload.durationMs))rows.push(r)}}catch(e){console.error('NOT-EVALUATED: gate-event carrier unreadable: '+e.message);process.exit(3)}const tail=rows.slice(-400);if(tail.length===0){console.error('NOT-EVALUATED: no goal-gate events carrying payload.durationMs in the carrier tail');process.exit(3)}const mine=tail.filter(r=>r.item_id==='AC-987');if(mine.length===0){console.error('NOT-EVALUATED: AC-987 has no goal-gate event inside the last 400 goal rows, so its cost is unmeasured this round');process.exit(3)}const measured=Math.max.apply(null,mine.map(r=>r.payload.durationMs));const rec=fs.readdirSync(gd).filter(n=>n.indexOf('AC-987-')===0)[0];if(!rec){console.error('UNMET: goals/ holds no AC-987 record');process.exit(1)}const line=fs.readFileSync(path.join(gd,rec),'utf8').split(NL).find(l=>l.indexOf('timeoutMs:')===0);if(!line){console.error('UNMET: AC-987 declares no timeoutMs, so the bound AC-1050 judges is the 60000ms default while its measured cost is '+measured.toFixed(0)+'ms');process.exit(1)}const bound=Number(line.slice(10).trim());if(!Number.isFinite(bound)||!(bound>0)){console.error('UNMET: AC-987 timeoutMs is not a positive number: '+JSON.stringify(line));process.exit(1)}if(!(measured<=bound*0.6)){console.error('UNMET: AC-987 measured '+measured.toFixed(0)+'ms = '+(100*measured/bound).toFixed(1)+'% of its declared '+bound+'ms bound (AC-1050 requires at most 60%)');process.exit(1)}if(!(bound<=measured*3)){console.error('UNMET: declared bound '+bound+'ms exceeds 3x the measured '+measured.toFixed(0)+'ms — that is a vacuous bump, not a calibration');process.exit(1)}const g=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types',path.join(root,'packages/quay/bin/quay.ts'),'goal','gate','AC-1050','--root',root],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});if(g.status!==0){console.error('UNMET: the standing judge AC-1050 still reads red (exit '+g.status+'): '+String(g.stderr||'').trim().slice(-300));process.exit(1)}console.log(JSON.stringify({measuredMs:Math.round(measured),declaredTimeoutMs:bound,ac1050:'green'}))"` ⇒ AC-987's declared timeoutMs sits between 1.67x and 3x its measured cost (so AC-1050's <=60% rule holds with real headroom, not a vacuous bump), the standing judge `quay goal gate AC-1050` exits 0 against the canonical goal store, and the criterion prints the measured cost plus the re-derived bound.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
- [x] 该轴仍暗,理由:本任务只改 goals/AC-987 的 timeoutMs 数据字段，未触碰 packages/ 任何代码，L_D/L_G 结构/依赖面零增量（ADR-007 暗轴声明）

## Touches
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `tasks/gap-meta-resolveacceptancetimeoutms.md`

## Evidence
- 判据实跑（canonical root）：`quay gate gap-meta-resolveacceptancetimeoutms` → PASS（exit 0）。
- 改前读数：`quay goal gate AC-1050` → exit 1，`UNMET: AC-987 measured 56092.983165ms against a declared timeoutMs of 90000ms (under 40% headroom)`。
- 改后读数：同一条命令 → exit 0，`acceptance passed (exit 0)`；AC-987 判据输出 `{"measuredMs":56259,"declaredTimeoutMs":120000,"ac1050":"green"}`。
- 判据能取假（三臂，跑在 `/tmp/falsify-root` 的一次性 root：`git init` + 复制 `goals/` 与 `.quay/gate-events.jsonl` + 软链 `packages/`，⛔ 未动 canonical 记录）：
  - ARM-A 声明界贴着实际成本（`timeoutMs=90000`）→ exit 1 `UNMET: AC-987 measured 56259ms = 62.5% of its declared 90000ms bound (AC-1050 requires at most 60%)`
  - ARM-B 空转抬界（`timeoutMs=500000`）→ exit 1 `UNMET: declared bound 500000ms exceeds 3x the measured 56259ms — that is a vacuous bump, not a calibration`
  - ARM-C 重推后的界（`timeoutMs=120000`）→ exit 0 `{"measuredMs":56259,"declaredTimeoutMs":120000,"ac1050":"green"}`
- 记录写法：`quay goal write AC-987 --timeout-ms 120000`（goal store ABI，provider 自提交 `goals: AC-987 field:timeoutMs by cli:<pid>`）——⛔ 未手改 `goals/*.md`。
- 成本漂移：canonical ledger 里 AC-987 最近 5 次读数 54220/54558/55531/56093/56259ms（随 GOAL-918 已 achieved AC 数量增长），120000 的界在 60% 规则下留到实测 ~72000ms 才触顶。
