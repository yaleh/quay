---
id: gap-goal-ac-title-link-unguarded-at-write-face
title: AC-1001 二次复发：标题点名 ACTIVE AC 的新任务在写入创建时无人判定 goal_ac（判定没落在每个生产者必经的那一点上）
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1001
---

## Proposal

（本轮 red 读数，实跑）`node packages/quay/bin/quay.js goal gate AC-1001 --json` ⇒ `verdict:"fail"` / exit 1，唯一命中：`gap-meta-handlerstatefor.md names active AC-1004 but declares no goal_ac`（采于 2026-12-21T09:38Z）。

（为什么上一轮修复没有兜住）上一轮 `tasks/gap-meta-goalacfromevidencekey-2.md`（`goal_ac: AC-1001`，status **done**）修的是 **producer 侧的派生**：`goalAcFromEvidenceKey` 在 autoDrive 的 evidenceKey 是裸数组名（`divergences`）时，从条目标题里的唯一 AC id 派生 `goal_ac`。它完全没有碰**写入面**——`packages/quay-native/src/store.ts` 的 `write()` 至今允许「标题点名一个 ACTIVE AC、却没有任何 `goal_ac`」的新任务直接落盘。于是任何不经那条派生路径的立案都会把同一个空链接重新造出来：本轮的 `gap-meta-handlerstatefor` 于 2026-12-21T09:08Z 落盘（task_write/CLI 直写），而它点名的 AC-1004 早在 2026-12-20T03:13:45Z 就已 active。⇒ **done ≠ 缺陷已从当前源码消失**；这条 criterion 今天为假，是因为判定从来没落在**每个生产者都必经的那一个点**上。

（存量发生率读数，硬规则 12——不是猜的）全库「标题点名 AC 却不声明 `goal_ac`」的任务 **104 条**（done 91 / superseded 9 / needs-human 3 / ready 1）。其中 queued（todo/ready）且未 PARKED 的当前 **1 条**：`gap-meta-handlerstatefor`（标题点名 AC-1004、AC-1020）。残余形态（任务落盘之后该 AC 才被激活 ⇒ 当时允许、今天违规）当前 **0 条**：唯一在办的违规任务是在其 AC 激活 14 小时之后创建的，所以**创建那一刻就足以判定**，不需要去追未来的激活事件。

（提案：把判定放在写入那一刻，且放进已有的单源模块，不新造并行机制）
- 正本模块：`packages/quay/src/goal-ac-write-face.ts`——它已经是 AC-190 写入面判定的单源，`store.ts` 已经 import 它（`writeFaceRejectionOnCreate` / `goalCarrierHasRecords`）。AC-1001 的判定加在同一个文件里，复用同一个启用条件。
- 新增两个纯函数 + verdict 类型：
  - `activeAcIds(goalDir)` → `{ evaluated: boolean, ids: string[], unreadable: string[] }`：只把 `goals/AC-*.md` 里 `status: active` 的 id 收进 `ids`；**读不懂的载体进 `unreadable`，⛔ 不得与「没有 active AC」同形**（硬规则 3b：判定器读不懂输入时不许返回与「合格」同形的值）。目录缺失/不可读 ⇒ `evaluated:false`。
  - `judgeGoalAcOnCreate({ title, status, body, goal_ac, activeAcs })` → `{ action: "allow" | "derive" | "reject", goal_ac?: string, why: string }`，`activeAcs: readonly string[] | null`（`null` = 未评估）。
- 唯一消费点：`packages/quay-native/src/store.ts` 的 `write()` **创建分支**（`existingRaw === null`），插在 `const finalBody = body !== undefined ? body : existingBody;` **之后**、`const raw = serialize(frontmatter, finalBody);` **之前**。⛔ 顺序是这条任务最容易做错的一步：派生必须发生在序列化之前，否则写出去的字节里根本没有这个字段（照抄现有 AC-190 判定会落在 `fs.writeFileSync` 之后，那里只能拒绝、无法补字段）。

（判定语义 = AC-1001 criterion 的自身谓词，⛔ 不加严也不放宽）
1. `status ∈ {todo, ready}` ∧ body 无 `**PARKED**` 开头的行 ∧ title 里出现 ACTIVE AC id ∧ `goal_ac` 缺失/空白：
   - 恰好 **1 个不同**的 ACTIVE AC id ⇒ `derive`：写入把 `goal_ac: <该 AC>` 落盘，并在 **stderr** 报一声（派生可以自助，但不许静默改作者的记录）。
   - **≥2 个不同**的 ACTIVE AC id ⇒ `reject`：抛错、点名全部 id、要求显式给 `goal_ac`；任务不落盘（绝不猜——同 `goalAcFromEvidenceKey` 的「0 或 ≥2 都不猜」先例）。
2. 其它一切 ⇒ `allow`，一个字段都不改：title 只点名 achieved/superseded 的 AC（存量 100 条这条形态不受影响）；status 不在 {todo,ready}；body 带 `**PARKED**`；已声明 `goal_ac`（不覆盖）；本工作区没有 goal 层（`goalCarrierHasRecords` 为假 ⇒ 第三方工作区不被挡，硬规则 12 的镜像）；`activeAcIds` 未评估（`evaluated:false` ⇒ 放行 + stderr 留痕，不伪装成「没有 active AC」）。
3. **只在创建时判**：已有任务的状态翻转永不因此被挡（照抄 AC-190 的 grandfather 语义——本库存量 115 条这类任务）。

（交付注记）`plugin/vendor/quay/dist/` 是 gitignore 的生成镜像，⛔ 不手改、不进 Touches；判定要对 MCP/CLI 消费面生效需走构建/镜像步骤（`plugin/scripts/sync-vendor.sh`）。改动 `packages/` 源码后，scoped 门与全量 suite 消费的是**预构建 dist**（`PREBUILT_DIST_MISSING` / stale），按 `gap-default-suite-excludes-real-builds` 的 build 边界在测试之外重建，⛔ 不在测试/fan-in 内跑 build。

（去重与粒度）按机制搜过：`goal-ac-write-face` / `writeFaceRejectionOnCreate` 的命中任务全部 done（`gap-ac190-write-face-rule-unreachable-under-no-verify` 等），claim 本 AC 的 `tasks/gap-meta-goalacfromevidencekey-2.md` 是 done（上一条修复，见上），**没有在办任务认领这个机制**。`task-granularity-advice.ts` 对下面三个 Touches 返回 `peers: []` / `mentions: []` ⇒ 粒度决策 **none found**。

## Acceptance Criteria

- [x] 纯函数七臂（红-first：今天 `judgeGoalAcOnCreate` 不存在，该命令必红）：`node --no-warnings --experimental-strip-types --input-type=module -e "import {judgeGoalAcOnCreate as j} from './packages/quay/src/goal-ac-write-face.ts';const cases=[[{title:'fix x AC-1004 y',status:'todo',body:'',goal_ac:undefined,activeAcs:['AC-1004']},'derive','AC-1004',null,'单 active ⇒ derive'],[{title:'AC-1004 vs AC-1020',status:'ready',body:'',goal_ac:null,activeAcs:['AC-1004','AC-1020']},'reject',null,null,'两个 active ⇒ reject(不猜)'],[{title:'AC-998 旧账',status:'todo',body:'',goal_ac:null,activeAcs:['AC-1004']},'allow',null,null,'只点名非 active ⇒ allow'],[{title:'AC-1004 x',status:'todo',body:'',goal_ac:'AC-1004',activeAcs:['AC-1004']},'allow','AC-1004',null,'已声明 ⇒ 不覆盖'],[{title:'AC-1004 x',status:'done',body:'',goal_ac:null,activeAcs:['AC-1004']},'allow',null,null,'非 queued ⇒ allow'],[{title:'AC-1004 x',status:'todo',body:'**PARKED** — 等人',goal_ac:null,activeAcs:['AC-1004']},'allow',null,null,'PARKED ⇒ allow'],[{title:'AC-1004 x',status:'todo',body:'',goal_ac:null,activeAcs:null},'allow',null,/not-evaluable/,'active 集未评估 ⇒ allow 但 why 可区分']];const bad=[];for(const [i,a,g,re,why] of cases){const v=j(i);if(!v||v.action!==a){bad.push(why+': '+JSON.stringify(v));continue}if(g!==null&&v.goal_ac!==g){bad.push(why+': goal_ac='+JSON.stringify(v.goal_ac));continue}if(re&&!re.test(String(v.why)))bad.push(why+': why='+JSON.stringify(v.why))}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({arms:cases.length,ok:true}))"` ⇒ exit 0 / 打印 `{"arms":7,"ok":true}`。
- [x] 存储面 e2e（同一判定在真实写入路径上，⛔ 不是纯函数回声）：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ fail 0，且该文件覆盖四条存储面臂：① 在 goals/ 含一条 active AC 的临时 workspace 里创建一个标题点名它、未声明 `goal_ac` 的 todo 任务 ⇒ **磁盘文件里有 `goal_ac: <该 AC>`**；② 标题点名两条 active AC ⇒ 创建抛错、消息点名两个 id、`tasks/` 下**没有**该文件；③ 对已存在的 queued 任务做状态翻转（无 `goal_ac`）⇒ 不被挡；④ goals/ 为空/缺失 ⇒ 不被挡。
- [x] criterion 转绿：`node packages/quay/bin/quay.js goal gate AC-1001 --json` ⇒ exit 0；今天它是 exit 1 并点名 `gap-meta-handlerstatefor.md`。

## Definition of Done

- [x] 上面三条判据实跑通过，且判据本身能取假：把 `derive` 分支改成 `allow` 时纯函数臂与存储面臂都必须红——回退前后的两次读数都贴进 Evidence（⛔ 不写「测过了」，写实际 command + exit code）。
- [x] AC-1001 的 criterion 现在为真（exit 0），且它的真不是靠改判据/改标题躲出来的：期满时若 `gap-meta-handlerstatefor` 仍在 queued，就用 `task_write` 给它补 `goal_ac`（它自己的 AC 命令针对 AC-1004，取它；`⛔ 不要给已经 done/superseded 的任务补` —— grandfather 不追溯）；若它已 done（fan-in 落地），它自然出列，⛔ 不做任何文件改动。
- [x] 修的是既有机制、不是并行机制：只改 `goal-ac-write-face.ts` 这一个正本模块 + `store.ts` 既有的创建分支；⛔ 不新脚本、不新 checker、不写第二份「标题里有哪个 AC」的字符串比较（硬规则 1 / 5b）。
- [x] 判定与 criterion 逐条对齐并且成对驱动到两个值：status（todo/ready vs done）、PARKED（有/无）、active（是/否/不可读）、id 个数（0/1/≥2）、goal_ac（有/无）、创建 vs 状态翻转——每一维都要在测试里两个值都跑到（硬规则 4：能取假的才是测量）。

## Evidence

判据 ①（纯函数七臂）：命令 = 本文件 AC 第 1 条 `- [x]` 项内联的那条 `node --no-warnings --experimental-strip-types --input-type=module -e "…"`（逐字复制、未改一个字符；cwd=worktree `/data/home/yale/work/quay-worktrees/gap-goal-ac-title-link-unguarded-at-write-face`）⇒ **exit 0**，stdout `{"arms":7,"ok":true}`。

判据 ②（存储面 e2e）：`node --no-warnings --experimental-strip-types --test --test-reporter=tap packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ **exit 0**，`# tests 18 / # pass 18 / # fail 0`。四条存储面臂逐条落到 `store.write()` 真写路径：AC-1001-1（单 ACTIVE ⇒ 磁盘文件与 HEAD blob 都有 `goal_ac: AC-1004`）、AC-1001-2（两个 ACTIVE ⇒ 抛错点名 AC-1004/AC-1020、`tasks/` 下无文件、无提交；同 fixture 显式 `goal_ac` 则放行）、AC-1001-3（既有 queued 任务翻状态不被挡、不新增字段）、AC-1001-4（goals/ 缺失/为空两种形态都不挡）。另加 AC-1001-5（status done / PARKED / 只点名非 active / 已声明 四个反向臂）与 activeAcIds 的 `unreadable` vs 「无 active」区分臂。

判据 ③（criterion 转绿）：`node packages/quay/bin/quay.js goal gate AC-1001 --json`（cwd=/data/home/yale/work/quay，生产 workspace）⇒ **exit 0**，`verdict:"pass"`，`treeSha b85df961f379a08e5adf115263b67f3c4afbdc96`，采于 2026-12-21T09:50:55Z；修复前同一命令 exit 1 / `verdict:"fail"`，唯一命中 `gap-meta-handlerstatefor.md names active AC-1004 but declares no goal_ac`（2026-12-21T09:46:59Z）。

DoD ①（判据能取假，回退前后两次读数）：把 `judgeGoalAcOnCreate` 的单 ACTIVE 分支 `action:"derive"` 改成 `"allow"`（其余不动）后重跑——
- 纯函数臂 ⇒ **exit 1**，stderr `单 active ⇒ derive: {"action":"allow","goal_ac":"AC-1004","why":"the title names exactly one ACTIVE goal AC (AC-1004) and no goal_ac was declared"}`；
- 存储面臂 ⇒ **exit 1**，`✖ AC-1001-1 …`，`AssertionError: the write face derives the ONE unambiguous ACTIVE AC` / `expected: "AC-1004"`（磁盘字节里没有派生字段）；
- 改回 `derive` 后同一命令 ⇒ exit 0 / `{"arms":7,"ok":true}`，测试 ⇒ exit 0 / `# pass 18`。

DoD ②（criterion 的真不是躲出来的）：到期时 `gap-meta-handlerstatefor` 仍为 `ready`（queued）且无 `goal_ac`，按 DoD 用 `task_write` 补 `goal_ac: AC-1004`（它自己的 AC 命令针对 AC-1004；commit `5002c3fc7` on `author`）——⛔ 未改 criterion、未改标题、未给任何 done/superseded 任务补字段。

DoD ③（既有机制，非并行机制）：diff 只碰 3 个文件——`packages/quay/src/goal-ac-write-face.ts`（新增两个纯函数，与 AC-190 同模块）、`packages/quay-native/src/store.ts`（既有 `write()` 创建分支 + 把 AC-190 已在用的 `goalDir` 表达式上提复用，消除第二份 `path.join`）、`packages/quay-native/test/goal-ac-write-face.test.mjs`。⛔ 无新脚本、无新 checker、无第二份「标题里有哪个 AC」的字符串比较。

DoD ④（每一维都跑到两个值）：status todo/ready（derive）vs done（allow）；PARKED 无（derive）vs 有（allow）；active 是（derive）/否（只点名 AC-998 ⇒ allow）/不可读（`activeAcs:null` ⇒ allow 且 `why` 含 not-evaluable）；id 个数 0（allow）/1（derive）/≥2（reject）；goal_ac 无（derive/reject）vs 有（allow 且不覆盖）；创建（受判）vs 状态翻转（grandfathered）。

## ADR-007 暗轴

- 该轴仍暗,理由:本任务只在既存模块（packages/quay/src/goal-ac-write-face.ts）里加纯函数判定，并接到 store.ts 已经 import 它的那个创建分支上；不新增模块、不新增依赖边、不动 carrier 路径，L_D/L_G 的 archguard 读数对本 diff 无增量（不是读作 0，是本改动不进入该图的边集），故未跑 instrumentation。

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-goal-ac-title-link-unguarded-at-write-face.md`
