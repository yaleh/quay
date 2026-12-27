---
id: AC-1087
title: 每个 goal AC 的判据成本都必须对它解析出的验收界标定——任意 goal（不只 GOAL-918/927）下，被闸门界杀死的 AC 若未声明
  timeoutMs、或实测跑过自己界的 60%，都必须转红
status: active
kind: criterion
goal: GOAL-920
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const p=\".quay/gate-events.jsonl\";let
  raw=\"\";try{const fd=fs.openSync(p,\"r\");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,8*1024*1024);const
  b=Buffer.alloc(len);fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);raw=\
  b.toString(\"utf8\")}catch(e){console.error(\"NOT-EVALUATED: gate-event
  carrier unreadable: \"+e.message);process.exit(3)}const rows=[];for(const l of
  raw.split(NL)){if(l.indexOf(\"goal\")<0)continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;if(type\
  of
  r.item_id!==\"string\"||!/^AC-[0-9]+/.test(r.item_id))continue;rows.push(r)}c\
  onst tail=rows.slice(-400);if(tail.length===0){console.error(\"NOT-EVALUATED:
  no goal-gate events in the carrier tail\");process.exit(3)}const
  maxBy={},killedBy={};for(const r of tail){const id=r.item_id;const
  d=(r.payload&&Number.isFinite(r.payload.durationMs))?r.payload.durationMs:nul\
  l;if(d!==null&&!(maxBy[id]>=d))maxBy[id]=d;if(String(r.verdict)===\"not-evalu\
  ated\"){const
  why=String((r.payload&&r.payload.reason)||\"\");if(/timeout|SIGKILL|spawn/i.t\
  est(why))killedBy[id]=why}}const bad=[];let seen=0;for(const f of
  fs.readdirSync(\"goals\")){if(!/^AC-[0-9].*[.]md$/.test(f))continue;const
  t=fs.readFileSync(\"goals/\"+f,\"utf8\");const id=(t.match(/^id:[
  \\t]*(AC-[0-9]+)/m)||[])[1];if(!id)continue;const tm=(t.match(/^timeoutMs:[
  \\t]*([0-9]+)/m)||[])[1];const declared=tm===undefined?null:Number(tm);const
  d=maxBy[id];if(d===undefined)continue;seen+=1;if(killedBy[id]!==undefined&&de\
  clared===null){bad.push(id+\" was killed at the gate bound
  (\"+killedBy[id].slice(0,80)+\") and declares no timeoutMs\");continue}const
  bound=declared===null?60000:declared;if(d>=bound*0.6)bad.push(id+\" measured
  \"+d+\"ms against \"+(declared===null?\"the 60000ms default (no timeoutMs
  declared)\":\"a declared timeoutMs of \"+declared+\"ms\")+\" —
  \"+Math.round(100*d/bound)+\"% of its own
  bound\")}if(seen===0){console.error(\"NOT-EVALUATED: no goal-store AC has a
  measured goal-gate duration in the carrier
  tail\");process.exit(3)}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  of \"+seen+\" measured AC(s) run at or past their bound with no calibrated
  headroom: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({measured:seen,calibrated:tru\
  e}))'"
expect: 当且仅当每条有实测 goal-gate 耗时的 AC 都留出 ≥40% 余量（记录自带 timeoutMs，或对默认界不到 60%）时 exit
  0；任何被界杀死且未声明 timeoutMs、或跑过自己界 60% 的记录都会让它 exit 1，于是重判据无法在 pass 与「未测量」之间静默摆动。
origin: "本轮 readings：AC-1008 verdict=not-evaluated、cause=spawn、reason『gate spawn
  error: spawn timeout after 75000ms (SIGKILL)』，而 goals/AC-1008-*.md 的
  frontmatter 无 timeoutMs（timeSeries 同 AC 前 3 轮 pass ⇒
  成本漂移）。三条既有标定规则全部漏掉它：AC-1074 的判据只认 criterion 文本里自带的 `timeout:`>60000（AC-1008
  没有）；AC-1050 的判据过滤 `goal: GOAL-918`；AC-1059 的判据过滤 GOAL-927。⇒ GOAL-920
  的重判据没有任何界的标定约束。字段 `gate`/`item_id`/`verdict`/`payload.durationMs` 均为本轮
  criteria 里 AC-1050/AC-1073 已在用的同一载体字段。"
activatedAt: 2026-12-27T12:40:41.576Z
statusLog:
  - at: 2026-12-27T12:40:41.576Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T12:40:41.576Z
---
