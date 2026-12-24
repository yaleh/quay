---
id: gap-meta-goals-ac-1052
title: Declare a calibrated record timeoutMs on GOAL-927's six shelling-out AC
  records so no acceptance arm is killed as not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1057
---
## Finding
AC-1052..AC-1057 all run scripts/analysis/goal927-branch-model-acceptance.mjs through the acceptance gate but declare no record `timeoutMs`, so the bound is resolved from the driver environment/default and AC-1054's activation arm has been recorded as not-evaluated (cause spawn) for 11 consecutive rounds instead of producing a verdict.

本轮读数（divergences[4].reason）= `"acceptance failed (exit 1) — GOAL-927 ACs whose criterion shells out but declare no record timeoutMs (the gate then resolves the 60000ms default, which is exactly what killed the activation arm): AC-1052,AC-1053,AC-1054,AC-1055,AC-1056,AC-1057"`，采于 2026-12-24T18:28:38Z，由 meta-driver 机械采集。
涉及机制关键词：`goals/AC-1052`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const fs=require("fs"),path=require("path");const files=fs.readdirSync("goals").filter(f=>/^AC-105[2-7].*[.]md$/.test(f));if(files.length<6){console.error("NOT-EVALUATED: found "+files.length+" of 6 GOAL-927 AC records under goals/");process.exit(3)}const dur={};try{const fd=fs.openSync(".quay/gate-events.jsonl","r");const st=fs.fstatSync(fd);const len=Math.min(st.size,4194304);const buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);for(const l of buf.toString("utf8").split("\n")){if(l.indexOf("goal")<0)continue;let r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!=="goal")continue;const d=r.payload&&r.payload.durationMs;if(typeof r.item_id==="string"&&Number.isFinite(d)&&!(dur[r.item_id]>=d))dur[r.item_id]=d}}catch(e){console.error("NOT-EVALUATED: gate-event carrier unreadable: "+e.message);process.exit(3)}const bad=[];for(const f of files){const t=fs.readFileSync(path.join("goals",f),"utf8");const id=(t.match(/^id:[ \t]*(AC-\d+)/m)||[])[1]||f;const m=t.match(/^timeoutMs:[ \t]*([1-9][0-9]*)$/m);if(!m){bad.push(id+" declares no record timeoutMs");continue}const d=dur[id];if(Number.isFinite(d)&&d>Number(m[1])*0.6)bad.push(id+" declares "+m[1]+"ms but a measured goal-gate run took "+d+"ms (>60% of the bound)")}if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}console.log(JSON.stringify({records:files.length}))'` ⇒ Exit 0 only when all six GOAL-927 AC records declare a positive integer `timeoutMs` AND no declaration sits below the already-agreed 60%-headroom relation (measured gate durationMs <= 0.6 x declared) for any run on record; exit 3 when the six records cannot be found, so an absent store never reads as a pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1052-完整-git-分支模型由统一只读判据判定-缺基线或无提交不能伪装满足.md`
- `goals/AC-1053-init-完整成功必然建立-develop-与独立主检出-未授权首个提交时如实未完成.md`
- `goals/AC-1054-cli-与-mcp-web-的-driver-激活入口统一要求完整分支模型并验证安全修复结果.md`
- `goals/AC-1055-常驻-driver-在分支模型失效后拒绝新的晋升与派发-修复后可恢复.md`
- `goals/AC-1056-打包安装入口与真实隔离任务链证明分支模型保证实际交付-证据独立可复核.md`
- `goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md`
- `tasks/gap-meta-goals-ac-1052.md`