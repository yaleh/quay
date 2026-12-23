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
extra: {}
goal_ac: AC-1050
---
## Finding
AC-1050 is achieved but reads fail: AC-987 measures 56,093ms against a declared timeoutMs of 90,000ms (62.3% > 60%), and AC-987's cost grows with the number of achieved GOAL-918 ACs it re-executes while its declared bound stays fixed — no mechanism re-derives a record's declared bound when measured cost grows.

本轮读数（divergences[2].reason）= `"acceptance failed (exit 1) — UNMET: AC-987 measured 56092.983165ms against a declared timeoutMs of 90000ms (under 40% headroom)"`，采于 2026-12-23T19:03:32Z，由 meta-driver 机械采集。
⚠️ 机制词 `resolveAcceptanceTimeoutMs` 命中【已完成】任务：gap-ac353-goal-store-deadline-resolver-not-kernel.md[done]、gap-ac354-negctl-anchor-symbol-retired.md[done]、gap-ac355-postmerge-reverify-develop-carries-slice.md[done]、gap-criterion-side-effect-unguarded-at-write-and-execution-surface.md[done]、gap-cross-project-replay-verify-goal-timeout-and-anti-drift-fixes-on-claudecodeui-and-quay-fleet.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node -e "const fs=require('fs'),path=require('path'),cp=require('child_process');const NL=String.fromCharCode(10);let root;try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())}catch(e){console.error('NOT-EVALUATED: canonical goal-store root unresolvable: '+e.message);process.exit(3)}const gd=path.join(root,'goals');if(!fs.existsSync(gd)){console.error('NOT-EVALUATED: goal store absent at '+gd);process.exit(3)}let rows=[];try{const fd=fs.openSync(path.join(root,'.quay','gate-events.jsonl'),'r');const st=fs.fstatSync(fd);const len=Math.min(st.size,4194304);const b=Buffer.alloc(len);fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);for(const l of b.toString('utf8').split(NL)){if(l.indexOf('goal')<0)continue;let r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate==='goal'&&typeof r.item_id==='string'&&r.item_id.indexOf('AC-')===0&&r.payload&&Number.isFinite(r.payload.durationMs))rows.push(r)}}catch(e){console.error('NOT-EVALUATED: gate-event carrier unreadable: '+e.message);process.exit(3)}const tail=rows.slice(-400);if(tail.length===0){console.error('NOT-EVALUATED: no goal-gate events carrying payload.durationMs in the carrier tail');process.exit(3)}const mine=tail.filter(r=>r.item_id==='AC-987');if(mine.length===0){console.error('NOT-EVALUATED: AC-987 has no goal-gate event inside the last 400 goal rows, so its cost is unmeasured this round');process.exit(3)}const measured=Math.max.apply(null,mine.map(r=>r.payload.durationMs));const rec=fs.readdirSync(gd).filter(n=>n.indexOf('AC-987-')===0)[0];if(!rec){console.error('UNMET: goals/ holds no AC-987 record');process.exit(1)}const line=fs.readFileSync(path.join(gd,rec),'utf8').split(NL).find(l=>l.indexOf('timeoutMs:')===0);if(!line){console.error('UNMET: AC-987 declares no timeoutMs, so the bound AC-1050 judges is the 60000ms default while its measured cost is '+measured.toFixed(0)+'ms');process.exit(1)}const bound=Number(line.slice(10).trim());if(!Number.isFinite(bound)||!(bound>0)){console.error('UNMET: AC-987 timeoutMs is not a positive number: '+JSON.stringify(line));process.exit(1)}if(!(measured<=bound*0.6)){console.error('UNMET: AC-987 measured '+measured.toFixed(0)+'ms = '+(100*measured/bound).toFixed(1)+'% of its declared '+bound+'ms bound (AC-1050 requires at most 60%)');process.exit(1)}if(!(bound<=measured*3)){console.error('UNMET: declared bound '+bound+'ms exceeds 3x the measured '+measured.toFixed(0)+'ms — that is a vacuous bump, not a calibration');process.exit(1)}const g=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types',path.join(root,'packages/quay/bin/quay.ts'),'goal','gate','AC-1050','--root',root],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});if(g.status!==0){console.error('UNMET: the standing judge AC-1050 still reads red (exit '+g.status+'): '+String(g.stderr||'').trim().slice(-300));process.exit(1)}console.log(JSON.stringify({measuredMs:Math.round(measured),declaredTimeoutMs:bound,ac1050:'green'}))"` ⇒ AC-987's declared timeoutMs sits between 1.67x and 3x its measured cost (so AC-1050's <=60% rule holds with real headroom, not a vacuous bump), the standing judge `quay goal gate AC-1050` exits 0 against the canonical goal store, and the criterion prints the measured cost plus the re-derived bound.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `tasks/gap-meta-resolveacceptancetimeoutms.md`