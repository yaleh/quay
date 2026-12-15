---
id: gap-meta-ac-985
title: AC-985 的期限覆盖门空转：文件名谓词匹配不到任何 AC 记录，其 pass 不含任何测量
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-985
---
## Finding
AC-985 的 criterion 遍历 goals/ 却用 /^AC-\d+\.md$/ 过滤文件名，而库里的 AC 记录一律是 AC-<id>-<slug>.md ⇒ 循环体一次都不执行，恒打印 missing:0 并 exit 0。它要守的『未声明期限』不变式因此完全未被测量，而本轮 AC-973 正是被未声明的默认期限 + grace 杀掉、读成 not-evaluated(spawn) 的活样本。

本轮读数（criteria[26].verdict）= `"pass"`，采于 2026-12-15T05:32:12Z，由 meta-driver 机械采集。
涉及机制关键词：`AC-985`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e "const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');const root=process.cwd();const crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-985','--json','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion;const run=(withDeadline)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ac985-'));fs.mkdirSync(path.join(d,'goals'));fs.writeFileSync(path.join(d,'goals','AC-999-fixture-gate.md'),'---\nid: AC-999\ntitle: fixture\nstatus: active\nkind: criterion\ngoal: GOAL-918\ncriterion: node --test fixture.test.mjs'+(withDeadline?'\ntimeoutMs: 120000':'')+'\nexpect: fixture\norigin: fixture\n---\n');const r=cp.spawnSync('bash',['-c',crit],{cwd:d,encoding:'utf8'});fs.rmSync(d,{recursive:true,force:true});return r.status};const withoutDeadline=run(false),withDeclared=run(true);if(withDeclared!==0){console.error('slugged fixture WITH a declared timeoutMs gave exit '+withDeclared+' (expected 0): the gate is red for the wrong reason');process.exit(1)}if(withoutDeadline!==1){console.error('slugged fixture WITHOUT a declared timeoutMs gave exit '+withoutDeadline+' (expected 1): the gate cannot see a slugged AC record, so its pass carries no measurement');process.exit(1)}console.log(JSON.stringify({sluggedFixtureDetected:true,withDeclared:withDeclared,withoutDeadline:withoutDeadline}))"` ⇒ 同一段 criterion 对『slug 命名且缺 timeoutMs』的夹具返回 1、对『slug 命名且声明 timeoutMs』的夹具返回 0 ⇒ 门能看见真实记录名，不再恒真。修好后该门会因其未加期限的记录而变红，那是正确的读数（让缺席可见），不是回归。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md`
- `tasks/gap-meta-ac-985.md`