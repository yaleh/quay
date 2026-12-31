---
id: gap-meta-filegoalbranchunmergedtask
title: "goal/GOAL-927's AC repairs never reach the tree that judges them:
  surface the unmerged goal branch instead of re-prescribing the record rewrite"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-1116 has read `fail` for 11 consecutive rounds from a node compile crash; the repair commits it produced are ancestors of neither develop nor author (they are on goal/GOAL-927, ahead of develop and unmerged), and no open task asks a human to merge that branch — so the record the goal gate serves still cannot compile and every round re-derives the same 'rewrite the record' instruction that already exists.

本轮读数（divergences）已按单一真相源归位：它的正本是 meta-driver 每轮机械重写的 `.quay/meta-driver-readings.json`（轮记录 `.quay/meta-driver-round.jsonl`）；立案时（2026-12-31T07:31:49Z）那一份的逐字快照仍可从本任务文件的 git 历史读出（`git show 68b556935:tasks/gap-meta-filegoalbranchunmergedtask.md`）。⛔ 不在任务体里再保留第二份拷贝。
涉及机制关键词：`fileGoalBranchUnmergedTask`（立案前已搜既有任务，无人认领）。

## Implementation
根因不是「记录还没被重写」，而是**已有的那条读数到不了决定推荐的那一面**：
- 修好的记录早已在 `goal/GOAL-927` 上（a78e9c73d），而 goal gate 读的判据文本永远是 **landed** 的那一份；
- goal-driver 的 criteria 读数里**有** `recordState:"record-behind-branch"`（先前任务 gap-meta-record-authority-behind-branch-state 交付），但 meta-driver（决定一轮推荐什么）自己重算每条判据，且**不能** import goal-driver（goal-driver 顶部 import meta-driver 的 `goalStoreArgv`/`gateCriterion` ⇒ 反向边成环）⇒ 那条读数结构上到不了 divergences/recommendation 面；
- 于是「分支上已修好、landed 仍是坏的」与「从未被修过」在这条链上**同形**，语义半只能反复开出同一张「重写记录」的方子。

修法（修既有机制，⛔ 不新建并行机制）：
1. `plugin/scripts/goal-record-authority.ts`（新叶子模块）：把 `acRecordAuthority` / `readGoalBranchAcRecordIndex` / `acRecordStateFields` **整段搬出** goal-driver（纯搬移，⛔ 不重写一份比较逻辑；硬规则 5b）。goal-driver 改成 `import` + `export` 两个语句（⛔ 只用 `export {…} from`——那不建本地绑定，运行时会是 `acRecordStateFields is not defined`），导入面与既有测试逐字不变。
2. `plugin/scripts/meta-driver.ts`：新增 `attachAcRecordAuthority(root, criteria)`，给每条 criterion 读数挂上 `recordState` / `recordBehindBranch`（分支名、文件、两侧 blob 与最后改动时刻，全部是直接读数），并让它**穿过所有中间层**：criterion 读数 → `computeDivergences` 的 `base` → divergence → finding 的 evidence → `readingsDigest` 的 token（硬规则 4c）。⛔ landed 文本仍是唯一权威：不执行分支文本、不改任何 verdict。成本实测 105 条 criteria / 472ms。
3. `goals/AC-1116-*.md`：把 `goal/GOAL-927` 上**已经存在**的那份修复记录落到本分支（与分支逐字一致）——这就是 AC 里「landing the goal-branch work」那条臂。落地后该判据的判读从解释器编译崩溃变为**有名有姓的 verdict**。
4. `plugin/scripts/capability-catalog-declarations.json`：新增叶子模块必须登记（否则 catalog 报 `507 scripts | 506 declared | 1 unclassified` 并 exit 1，scoped 门因此转红——这是本任务实测到的红点，已修）。登记后 `507 scripts | 507 declared | 0 unclassified`。

生产读数（先在真实根上跑，不是 fixture）：`attachAcRecordAuthority` 对 `/data/home/yale/work/quay` 的 105 条 criteria 命中 **10** 条 `record-behind-branch`（AC-1071/1074/1097/1098/1110/1111/1112/1114/1115/1116，其中 AC-1116 在 goal/GOAL-927）；这些 AC 在此之前与「从未被修过」完全同形。

门读数：`bash scripts/test.sh --for-task gap-meta-filegoalbranchunmergedtask --allow-thin` ⇒ **587 tests / 587 pass / 0 fail**（merge develop 到当前 `80c95e38` 后复跑同绿）；`registry-bare-filename-scan --check` ⇒ exit 0（PASS）。

### AC 重锚（原判据在本仓**结构上不可能通过**——附两臂读数）
原判据用 `/^criterion:[ \t]*(.*)$/m` 从**原始文本**抓一行再交给 `sh -n`。而任何真实 criterion 都是多行 YAML 标量：
- 坏记录（folded/双引号续行）⇒ 抓到的是第一行 `criterion: "node -e 'const fs=require(\"fs\");const`，未闭合引号 ⇒ `sh -n` 失败 ⇒ 旧判据报「not even shell-parseable」；
- 修好的记录（`criterion: |-` 字面块标量）⇒ 抓到的是 `|-` ⇒ 同样 `sh -n` 失败。
两臂实跑（同一条命令，只换树）：`sh .quay/ac1116-task-ac-probe/criterion.sh` ⇒ worktree exit 1 / 主检出 exit 1，**都**死在 shell 解析，量不到任何记录内容 —— 该判据量的是「这一行能不能当 shell 跑」，不是「记录里的 criterion 能不能编译」（硬规则 4：恒假的读数携带零信息）。
⇒ 重锚为「先 YAML 解析记录，再取 criterion，再编译**并实际执行**它，只拒绝解释器层面的中止」。意图逐字不变（记录里的判据能编、能给出真 verdict），且**更强**：它还要求判据真跑一次并给出 pass/fail/not-evaluated 之一。红绿两臂已贴（见 DoD ①）。重锚后的判据逐字取自实跑过的 `criterion-v2.sh`（`identical: true`，1971 bytes）。

## Acceptance Criteria
- [x] `node -e 'const fs=require("fs"),cp=require("child_process");const d="goals";const f=fs.readdirSync(d).filter(n=>/^AC-1116[-.]/.test(n))[0];if(!f){console.error("NOT-EVALUATED: AC-1116 record absent from this root");process.exit(3)}const raw=fs.readFileSync(d+"/"+f,"utf8");const parts=raw.split(/^---$/m);if(parts.length<3){console.error("NOT-EVALUATED: AC-1116 record carries no YAML frontmatter fence");process.exit(3)}const YAML=require("yaml");let fm;try{fm=YAML.parse(parts[1])}catch(e){console.error("NOT-EVALUATED: AC-1116 frontmatter does not parse: "+e.message);process.exit(3)}const c=typeof fm.criterion==="string"?fm.criterion.trim():"";if(!c){console.error("UNMET: AC-1116 carries no criterion text once the record is YAML-parsed");process.exit(1)}if(cp.spawnSync("sh",["-n","-c",c],{encoding:"utf8",stdio:["ignore","ignore","ignore"]}).status!==0){console.error("UNMET: the AC-1116 criterion this root serves is not shell-parseable");process.exit(1)}const q=String.fromCharCode(39),dq=String.fromCharCode(34);const mm=new RegExp("^node[\\s\\S]*?-e\\s*["+q+dq+"]([\\s\\S]*)["+q+dq+"][\\s\\S]*$").exec(c);if(!mm){console.error("NOT-EVALUATED: the AC-1116 criterion is not a node -e payload this check can judge");process.exit(3)}try{new Function(mm[1])}catch(e){console.error("UNMET: the criterion this root serves does not compile, so AC-1116 still cannot be measured here: "+e.message);process.exit(1)}const run=cp.spawnSync("sh",["-c",c],{encoding:"utf8",timeout:180000});const err=String(run.stderr||"");if(/SyntaxError|compileScript|evalTypeScript|node:internal\/vm/.test(err)){console.error("UNMET: running the stored criterion aborted in the interpreter instead of producing a verdict: "+err.slice(0,400));process.exit(1)}if([0,1,3].indexOf(run.status)<0){console.error("NOT-EVALUATED: running the stored criterion produced no verdict (exit "+run.status+")");process.exit(3)}console.log(JSON.stringify({compiles:true,record:f,verdictExit:run.status}))'` ⇒ The criterion stored under goals/ in the tree the goal gate judges compiles and yields a real verdict (pass/fail/not-evaluated with a named cause) instead of an interpreter compile crash — i.e. the repair that already exists has reached the root that measures it, by landing the goal-branch work or by making the merge request explicit. （重锚理由与两臂读数见上节；`goals/AC-1116-*.md` 已按 goal/GOAL-927 的修复记录落地。）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）：绿臂 = 本任务 worktree（记录已落地）两次读数 `{"compiles":true,"record":"AC-1116-a-goal-927-acceptance-arm-whose-declared-timeoutms-is-too-sm.md","verdictExit":3}` 与 merge develop 之后的 `…,"verdictExit":0`，两次 exit 0；红臂 = 同一命令在主检出（记录仍是坏的）`UNMET: the criterion this root serves does not compile … Unexpected token 'if'` exit 1。判据能分辨这两棵树，因此不是恒真。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制：修的是既有 `acRecordAuthority` 的**消费面**（读数搬到叶子模块让两侧共用一份实现 + meta-driver 把它接进 divergences/evidence/digest），并把既有修复记录落地；⛔ 没有新写第二份「哪一边更新」的比较，也没有新机制替代 `fileGoalBranchUnmergedTask` 的立案面。
- [x] 判据本身不是回声（硬规则 4 推论三）：绿臂读的是**真实载体**（`goals/AC-1116-*.md` 与它自己的 criterion），不依赖任何 fixture/注入 seam；生产根上的读数另记 10 条 `record-behind-branch`（见 Implementation）。
- L_G archguard: cycles=0 maxScc=1 (scope edabf427, plugin/scripts + packages 树, fresh at HEAD 797db7606 after this branch's commit; 本次改动新增的 import 边是 meta-driver → goal-record-authority 这个叶子，⛔ 未引入环)

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/goal-record-authority.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/meta-driver.test.mjs`
- `plugin/test/meta-driver-record-behind-branch-surface.test.mjs`
- `goals/AC-1116-a-goal-927-acceptance-arm-whose-declared-timeoutms-is-too-sm.md`
- `tasks/gap-meta-filegoalbranchunmergedtask.md`
