---
id: gap-meta-achievedinvariantself
title: AC-1072's criterion can never report green and its record declares no
  deadline — the achieved-carrier invariant is permanently unmeasurable
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1072
---
## Finding
AC-1072 is the only record encoding 'an achieved AC whose carrier identity is moved by a later commit must be regenerated in the same landing, else must not read achieved' — precisely the decay this round measured on AC-1065 (audited commit no longer the path's latest) and AC-1068 (build evidence predates the newest carrier commit). Yet the gate killed it at the 60000ms default (`not-evaluated`, cause `timeout`), and its criterion collects rows ONLY for exit 3 and failures ONLY for non-zero, so a population where every achieved GOAL-927 AC passes returns exit 3 ('nothing judged') instead of 0 — the invariant can never be measured as satisfied, only as refuted or unmeasurable.

本轮读数（criteria.AC-1072.cause）= `"timeout"`，采于 2026-12-26T16:00:11Z，由 meta-driver 机械采集。
涉及机制关键词：`ACHIEVEDINVARIANTSELF`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const rec=fs.readdirSync("goals").find(n=>/^AC-1072[-.]/.test(n));if(!rec){console.error("NOT-EVALUATED: AC-1072 record absent from goals/");process.exit(3)}const t=fs.readFileSync(path.join("goals",rec),"utf8");const tm=/^timeoutMs:[ ]*([1-9][0-9]*)[ ]*$/m.exec(t);const crit=JSON.parse(cp.execFileSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1072","--json","--root",process.cwd()],{encoding:"utf8",stdio:["ignore","pipe","ignore"]})).criterion;if(typeof crit!=="string"||crit.trim()===""){console.error("NOT-EVALUATED: AC-1072 carries no criterion text");process.exit(3)}const arm=(body)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),"ac1072-arm-"));fs.mkdirSync(path.join(d,"goals"));fs.writeFileSync(path.join(d,"goals","AC-9001-fixture.md"),["---","id: AC-9001","status: achieved","goal: GOAL-927","criterion: "+JSON.stringify(body),"---",""].join(String.fromCharCode(10)));const r=cp.spawnSync("sh",["-c",crit],{cwd:d,encoding:"utf8",maxBuffer:67108864,timeout:590000});fs.rmSync(d,{recursive:true,force:true});return r.status};const green=arm("true");const red=arm("false");const bad=[];if(!tm)bad.push("the record declares no positive timeoutMs, so the gate runs the scan at the 60000ms default and kills it (measured this round: verdict not-evaluated, cause=timeout)");if(green!==0)bad.push("a population whose only achieved GOAL-927 AC PASSES its own criterion made the scan exit "+String(green)+" instead of 0 — the invariant cannot be measured as satisfied, so a green reading is unreachable by construction");if(red!==1)bad.push("a population whose achieved GOAL-927 AC FAILS its own criterion made the scan exit "+String(red)+" instead of 1 — a refuted achieved AC would not be reported");if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}console.log(JSON.stringify({timeoutMs:Number(tm[1]),greenArm:green,redArm:red}))'` ⇒ The record declares a positive `timeoutMs`; the recorded criterion exits 0 over a fixture whose single achieved GOAL-927 AC passes and 1 over one whose achieved AC fails — i.e. the invariant can be read as satisfied AND as refuted, not only as unmeasurable.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md`
- `tasks/gap-meta-achievedinvariantself.md`

## 暗轴（ADR-007）

- L_G：该轴仍暗,理由:本任务只改 goals/AC-1072 这一条判据记录（补 timeoutMs 并重写其 node -e 判据文本），不新增、移动或删除任何模块与 import 边，实际改动文件仅 goals 下一条，L_D/L_G 本轮没有可测对象，故两轴仍暗而非读数为零
