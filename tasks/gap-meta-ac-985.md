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

## AC
- [x] `node -e "const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');const root=process.cwd();const crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-985','--json','--root',root],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion;const run=(withDeadline)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ac985-'));fs.mkdirSync(path.join(d,'goals'));fs.writeFileSync(path.join(d,'goals','AC-999-fixture-gate.md'),'---\nid: AC-999\ntitle: fixture\nstatus: active\nkind: criterion\ngoal: GOAL-918\ncriterion: node --test fixture.test.mjs'+(withDeadline?'\ntimeoutMs: 120000':'')+'\nexpect: fixture\norigin: fixture\n---\n');const r=cp.spawnSync('bash',['-c',crit],{cwd:d,encoding:'utf8'});fs.rmSync(d,{recursive:true,force:true});return r.status};const withoutDeadline=run(false),withDeclared=run(true);if(withDeclared!==0){console.error('slugged fixture WITH a declared timeoutMs gave exit '+withDeclared+' (expected 0): the gate is red for the wrong reason');process.exit(1)}if(withoutDeadline!==1){console.error('slugged fixture WITHOUT a declared timeoutMs gave exit '+withoutDeadline+' (expected 1): the gate cannot see a slugged AC record, so its pass carries no measurement');process.exit(1)}console.log(JSON.stringify({sluggedFixtureDetected:true,withDeclared:withDeclared,withoutDeadline:withoutDeadline}))"` ⇒ 同一段 criterion 对『slug 命名且缺 timeoutMs』的夹具返回 1、对『slug 命名且声明 timeoutMs』的夹具返回 0 ⇒ 门能看见真实记录名，不再恒真。修好后该门会因其未加期限的记录而变红，那是正确的读数（让缺席可见），不是回归。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md`
- `tasks/gap-meta-ac-985.md`
### 实现轮读数（2026-12-15，worktree `/home/yale/work/quay-worktrees/gap-meta-ac-985`）

- **AC（任务自身判据，逐字运行）**：worktree 内 `node -e` 原件 ⇒ exit 0，stdout
  `{"sluggedFixtureDetected":true,"withDeclared":0,"withoutDeadline":1}`
  （slug 命名 + 声明 `timeoutMs: 120000` ⇒ 0；slug 命名 + 缺 `timeoutMs` ⇒ 1）。
- **负控制（判据能取假）**：同一段夹具换回**未修**的 criterion（主检出 `author` 的 blob，`/^AC-\d+\.md$/`）⇒ exit 1，stderr
  `slugged fixture WITHOUT a declared timeoutMs gave exit 0 (expected 1): the gate cannot see a slugged AC record, so its pass carries no measurement`
  ⇒ 本次改动是把恒真门翻成真测量，不是恒真。
- **生产载体 A/B（同一 `goals/` 库，worktree 内 309 个 slug 命名 AC 记录）**：
  - 改动后 criterion（worktree `goal show AC-985 --json` 取出后 `bash -c`）⇒ exit 1，stderr
    `GOAL-918 ACs whose criterion spawns node --test but declare no record timeoutMs (…): AC-957,AC-958,AC-959,AC-960,AC-961,AC-962,AC-963,AC-964,AC-965,AC-966,AC-968,AC-972,AC-985`
    ⇒ 13 条被看见（正是任务说明预期的「正确变红」——让缺席可见，不是回归）。
  - 改动前同一库（主检出 blob）⇒ exit 0，stdout `{"checked":"GOAL-918 test-spawning ACs","missing":0}`（循环体 0 次执行，pass 不含测量）。
- **机制落点（⛔ 不新建并行机制）**：只改 `goals/AC-985-….md` 的 `criterion`，经 goal store 自身写手落盘
  （`quay goal write AC-985 --criterion …`，提交 `f37e6a931 goals: AC-985 field:criterion,origin by cli:3137086`）；
  谓词 `/^AC-\d+\.md$/` ⇒ `/^AC-\d+(-.*)?\.md$/`（仍接受裸名），并把 `checked` 从固定字符串改为**实际检查条数** `n`。
  未触碰 `resolveAcceptanceTimeout` / `GoalFrontmatter.timeoutMs` 机制。
- **标题归一**：实现轮把 `## AC（draft）` / `## DoD（draft）` 改为 done gate 注册的 `## AC` / `## DoD`
  （`packages/quay-native/src/store.ts:2360` 只读后一组名字；draft 变体仅 ready 门注册）。
## ADR-007 暗轴记录
- 该轴仍暗,理由:本任务只改 `goals/AC-985-….md` 的 criterion 谓词（记录内的一段 node -e 读数），未新增或移动模块、未改 import 边，L_D/L_G 结构量不变；其验收是行为级 fixture A/B（见上节读数），不是依赖结构读数。