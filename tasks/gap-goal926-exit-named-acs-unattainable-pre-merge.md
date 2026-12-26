---
id: gap-goal926-exit-named-acs-unattainable-pre-merge
title: GOAL-926 退出条件第一句「AC-1033..AC-1041 全部 achieved」在合并前结构上不可达：六条具名 AC
  每轮被激活闸以「主检出缺载体」拒绝，而它们的载体只在 goal/GOAL-926 上 ⇒ 提 option (a) 新增 AC-1067（逐条在域性 +
  两个根的载体对照），⛔ 不写 goal store、⛔ 不翻任何状态、⛔ 不降门槛
status: superseded
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  goal: GOAL-926
  schema: execution
  superseded: true
  superseded_at: 2026-12-26
  superseded_by:
    - AC-1067
    - gap-goal926-carrier-batch-readiness-lease-settlement
    - gap-goal926-carrier-batch-shadow-multicheckout
  superseded_reason: 已采纳：创建 AC-1067（draft，GOAL-926，ATTAINABILITY only）；红臂实测 exit
    1：6/9 named ACs draft，carriers inCanonicalCheckout=false /
    onGoalBranch=true（AC-1033/1037/1038/1039/1040/1041）。载体分批 =
    gap-goal926-carrier-batch-readiness-lease-settlement /
    gap-goal926-carrier-batch-shadow-multicheckout。
---
**type:** proposal

## Proposal

**结论｜option (a)**：为 GOAL-926 新增一条 `status: draft` 的判据 AC（建议编号 **`AC-1067`**——现存最大为 `AC-1064`，`AC-1065` / `AC-1066` 已被 GOAL-927 的两条在飞提案预定 ⇒ 硬规则 8 不复用），把退出条件第一句今天**结构上不可达**的机制，落成一条**逐条具名、每轮会红**的读数：退出条件点名的每条 AC 都必须已离开 `draft`，且判据并排打出「该 AC 的 criterion 载体在**它自己的求值根**（`refs/heads/goal/GOAL-926`）上可解析」与「同一载体在**激活闸读的主检出**上缺席」。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改任何 AC 的 criterion/expect、⛔ 不降任何证据门槛、⛔ 不创建载体。

### 一、逐字：当前未被覆盖的是哪一句

`goal_get GOAL-926` 读回的正文 `## 退出条件` 首句，逐字：

> AC-1033..AC-1041 全部 achieved；其中 AC-1041 必须有来自上述同一项目多 checkout 实际开发流的可复核报告，且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim。

**未被覆盖的是「AC-1033..AC-1041 全部 achieved」这一分句**——不是七族清单（那一半已由 `gap-goal926-ac1041-seven-family-expect` 写进 AC-1041 的 `expect`）。这九条记录今天有**六条仍是 `draft`**：

```
在域(10, status ∈ {active, achieved, needs-human}):
  AC-1034 achieved  AC-1035 achieved  AC-1036 achieved
  AC-1042 achieved  AC-1043 achieved  AC-1044 achieved  AC-1047 achieved  AC-1060 achieved
  AC-1051 active    AC-1063 active
退出条件点名却不在域(6, 全为 draft):
  AC-1033  AC-1037  AC-1038  AC-1039  AC-1040  AC-1041
```

⇒ 判官 `buildSufficiencyPrompt` 只把在域 AC 的 `(id,title,expect)` 交给语义半；这六个 id **一次都不出现**在它的输入里。一份只含 AC-1034/1035/1036 + 八条仪表判据的集合，无论怎样全部达成，都不可能蕴含「AC-1033..AC-1041 全部 achieved」——任何判官都会（正确地）判 `insufficient`。

### 二、读数（本轮重取，命令与原文）

**R1｜判决是确定且稳定的，且抽取谓词不是恒零仪器。** `.quay/goal-round.jsonl` 全量 `goal-sufficiency` fact 按 (goal, verdict) 分布：

```
94 covered / 94 insufficient
  GOAL-918 covered × 47     GOAL-920 covered × 47
  GOAL-926 insufficient × 47   GOAL-927 insufficient × 47
```

⇒ GOAL-926 在**日志内 47/47 轮**读到 `insufficient`（硬规则 2 的两半都取到：同一谓词能读出 `covered`，故这不是恒真读数）。本轮 round 16（ts `2026-12-25T03:50:07.885Z`）的 `sufficiency` 相位 **60230ms** ⇒ 语义半**真的实跑过**，不是缓存命中、也不是「在域集合为空」的机械短路。

**R2｜驱动自己的读数：六条每轮被判 `activate`、每轮被拒，且拒绝原因点名载体。** 同一轮 `facts[?].goal-ring.activationBlocked` 共 12 条，其中 6 条属 GOAL-926，逐条形如（首条逐字）：

```
{"ac":"AC-1033","goal":"GOAL-926","cause":"criterion-capability-unevaluated",
 "storeCode":"criterion-capability-unevaluable",
 "missingCarriers":["scripts/analysis/goal926-claim-readiness-check.mjs"],
 "rules":["uncertifiable-executed-artifact"],"carrierReading":"judged",
 "reason":"write exit 2: goal-store: write failed: cannot activate AC-1033: criterion-capability-unevaluable: …"}
```

其余五条同形，`missingCarriers` 分别为 `plugin/test/claim-lease-liveness.test.mjs`(AC-1037)、`plugin/test/claim-settlement-recovery.test.mjs`(AC-1038)、`plugin/test/claim-shadow-driver-observation.test.mjs`(AC-1039)、`plugin/test/goal926-multicheckout-validation.test.mjs`(AC-1040)、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`(AC-1041)。

**R3｜那六条载体不是不存在，它们只在判据真正运行的树上。** 本轮同一时刻的 `fs` / `git` 读数：

```
主检出 /data/home/yale/work/quay：六条路径逐条 ABSENT
refs/heads/goal/GOAL-926（tip a17caa7f7）：六条路径逐条 PRESENT
判据 worktree /home/yale/work/quay-worktrees/goal-GOAL-926：HEAD = a17caa7f7（= 分支 tip），六条逐条 PRESENT
```

**R4｜同一个判定函数在两个根上给出相反结论（直接 `import`，只读，本轮亲测）。**

```
$ node --experimental-strip-types -e '…judgeCriterionCapability(criterion,{root})'
AC-1033 | 主检出: not-evaluated criterion-capability-unevaluable | goal worktree: read-only null
AC-1037 | 主检出: not-evaluated criterion-capability-unevaluable | goal worktree: read-only null
AC-1041 | 主检出: not-evaluated criterion-capability-unevaluable | goal worktree: read-only null
```

**R5｜机制落点：激活读主检出，求值读判据 worktree。**

```
packages/quay/src/core/goal-store.ts:1161  const gateRoot = resolveGitRoot(goalDir) ?? path.dirname(goalDir);
packages/quay/src/core/goal-store.ts:1161  capabilityRefusalAt(criterionCmd, gateRoot, workspaceRootForCapability)
packages/quay/src/core/goal-store.ts:1177  runAcceptance({ command: criterionCmd, cwd: gateRoot, … })
packages/quay/src/core/goal-store.ts:2066  const gateCwd = criterionCwdFor(root, buildCriterionRoots(...), rec)   ← 求值点用判据根
packages/quay/src/core/criterion-capability.ts:688  capabilityRefusalAt(criterion, criterionCwd, workspaceRoot)
```

`capabilityRefusalAt` 自己的文档逐字写「The ARTIFACTS … resolve against `criterionCwd` — the tree the command will actually run in」。**激活路径传的 `gateRoot` 不是那棵树**；`orchestration/SPEC-goal-branch-2026-10-03.md §5 B1` 的 branch-mode 判据根只覆盖了**三个求值点**（gate CLI / I5 / sweep），激活闸是**第四个**、从未接线。这是硬规则 5b 的形态：修好了求值根，没修激活根。

**R6｜死锁链（每一环都是本轮读数，不是推断）。** 退出条件要求六条 `achieved`（§一）→ 达成必须先 `active`（`goal-driver.ts:5177` 裁定 3：驱动不得把 `draft` 翻成 `achieved`；pass 1 的 gate 集合只遍历 `active`）→ 激活必须先过能力闸（R2）→ 能力闸读主检出（R5）→ 主检出里六条载体不存在（R3）且**按 DIR/SPEC 设计也不会在合并前存在**（branch-mode goal 的交付物落在 `goal/GOAL-926`）→ 而合并由退出条件自身决定（同节逐字：「Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge」），本轮 `goal-ring.closeBlocks` 对 GOAL-926 的读数逐字为 `{"verdict":"blocked-unmerged-branch","branchTip":"a17caa7f704a36589a46a309dec3087d4d88d0b5"}`。**⇒ 退出条件在合并前不可达，而合并的唯一闸门是退出条件。** 这一环不是 AC 文本缺口，但它是「在域集合永远覆盖不了退出条件」的真正成因——本任务要把它变成一条具名红读数，而不是继续每轮复读 `insufficient`。

### 三、为什么现有 10 条在域 AC 没有一条覆盖得住它

- **AC-1042 / AC-1043 / AC-1044**（达成）：判的是「active goal 至少要有一条 active/achieved AC」。今天 GOAL-926 自己那几条仪表判据就满足它 ⇒ **自证通过**，与本任务点名的六条是否在域无关。`gap-ac1044-enforceability-criterion-discharged-by-meta-acs`（done）记的正是这个反模式。
- **AC-1047**（达成）：判「draft AC 点名的产物在三个判定根上都缺席且无 todo/ready 承接」。六条产物今天在 `refs/heads/goal/GOAL-926` 上**存在**、六条承接任务**全部 done** ⇒ 它按构造通过（这正是它 2026-12-23 为「载体写在 goal 分支上」修订过的那一半）。
- **AC-1051**（active，仍红）：判「draft AC 已有 DONE 承接 ⇒ 必须有机制产出的 commitment-pending 读数」。它只要求**读数存在**，不要求那六条离开 `draft`；而且它自己今天就是红的。
- **AC-1060**（达成）/ **AC-1063**（active，红）：parking 命令可取自假、supersede 镜像——与本题无关。
- **AC-1061**（draft）：本身被同一道激活闸挡住，不能充当自己的证据。

⇒ 在域集合里**没有一条**的题目是「退出条件点名的 AC 是否已入域 / 是否可判定」。这就是缺口。

### 四、为什么新 AC 覆盖得住（以及它明确不覆盖什么）

（i）**subject 取自 goal 记录自己的 `## 退出条件` 文本**：判据用 `AC-(\d+)\.\.AC-(\d+)` 从 GOAL-926 正文抽出区间再展开成 id 列表 ⇒ 退出条件一改，被测集合自动跟着改，**不可能与退出条件漂移**（这正是 47/47 轮复读里没人接住的那一半：判官的 subject 是 AC 集合，而集合从不包括「这些 AC 是否在域」）。

（ii）**红臂逐条具名 + 并排两个根**：缺口从「判官说 insufficient」变成「六条具名 AC + 各自载体在哪棵树」，可归因、可派工。

（iii）**绿臂只有一个条件**：九条全部离开 `draft`（∈`{active, achieved, needs-human}`）——恰好是退出条件第一句变成可达/已达成的那一刻。

（iv）⛔ **诚实边界（硬规则 3b / AC-1044 的反模式）**：这条 AC 判的是**在域性与可判定性**，**不是**六条各自的产品判决。六条各自 pass 仍由它们自己的 criterion 决定；本 AC 不得被当作「实现已达成」的证据，也不替代 AC-1041 对七族报告的承接。它的作用是让「六条无法进入判官视野」这件事**有主人、有读数、有红臂**。

### 五、逐字待写记录（人裁定采纳后，由执行者经 goal store 写入；⛔ 本任务不写）

```
id: AC-1067
title: GOAL-926 退出条件点名的每条判据都必须已离开 draft，且判据须并排读出「载体在判据自己的求值根（refs/heads/goal/GOAL-926）上可解析」与「同一载体在激活闸读的主检出上缺席」
goal: GOAL-926
status: draft
phase: pre-merge
timeoutMs: 60000
criterion: node -e "<下方程序：单行；YAML 双引号标量内每个 " 需写成 \"；程序自身只用双引号字符串，不含任何单引号，故 shell 侧用单引号包裹即可>"
expect: Exit 0 only when EVERY AC named by GOAL-926's own `## 退出条件` range (today AC-1033..AC-1041) has left `draft`, i.e. its store status is in {active, achieved, needs-human}; the pass prints the full per-AC table so the green is attributable rather than empty.
        Exit 1 naming every still-non-in-scope AC WITH its two-root carrier reading — for each carrier path named by that AC's own criterion: present under the canonical checkout (the tree the activation gate reads) and present under refs/heads/goal/GOAL-926 (the tree its criterion actually runs in). A draft AC whose carrier is absent from the canonical checkout but present on the goal branch is the exact deadlock this criterion exists to name.
        Exit 3 (NOT-EVALUATED, never 0 and never 1) when the canonical store cannot be located via `git rev-parse --path-format=absolute --git-common-dir`, when `goals/` is absent, when the GOAL-926 record or its `## 退出条件` section cannot be read, when that section names no `AC-<n>..AC-<n>` range, when any exit-named AC record is absent from the store, or when any of them carries no parseable `status` field — an absent record is not a draft one, and a green must never come from an unreadable store.
        The carrier half is itself three-valued: when `refs/heads/goal/GOAL-926` cannot be listed, `onGoalBranch` reads null (not false) and the AC is reported with that null, so "could not check the goal branch" never masquerades as "absent there".
        ⛔ This criterion is evidence for ATTAINABILITY only; it is not evidence that any of the nine ACs passes its own criterion.
```

**criterion 程序（本轮四条臂全部实跑的同一份，逐字）：**

```js
const fs=require("fs"),cp=require("child_process"),path=require("path");
const NL=String.fromCharCode(10);
let root;
try{root=path.dirname(cp.execFileSync("git",["rev-parse","--path-format=absolute","--git-common-dir"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim())}
catch(e){console.error("NOT-EVALUATED: canonical store root unresolvable via git rev-parse --git-common-dir: "+e.message);process.exit(3)}
const gdir=path.join(root,"goals");
if(!fs.existsSync(gdir)){console.error("NOT-EVALUATED: goal store absent at "+gdir);process.exit(3)}
const files=fs.readdirSync(gdir).filter(n=>n.endsWith(".md"));
const read=n=>fs.readFileSync(path.join(gdir,n),"utf8");
const splitT=t=>{if(!t.startsWith("---"))return null;const e=t.indexOf(NL+"---",3);if(e<0)return null;return{fm:t.slice(3,e),body:t.slice(e+4)}};
const field=(f,k)=>{const m=new RegExp("^"+k+":[ \\t]*(.*)","m").exec(f);return m?m[1].trim().replace(/^[\x22\x27]+|[\x22\x27]+$/g,""):null};
const recs={};
for(const n of files){if(!n.startsWith("AC-"))continue;const p=splitT(read(n));if(!p)continue;const id=field(p.fm,"id");if(!id)continue;recs[id]=p}
const goalFile=files.find(n=>n.startsWith("GOAL-926"));
if(!goalFile){console.error("NOT-EVALUATED: GOAL-926 record absent under "+gdir);process.exit(3)}
const gp=splitT(read(goalFile));
if(!gp){console.error("NOT-EVALUATED: GOAL-926 carries no parseable frontmatter");process.exit(3)}
const exitText=(gp.body.split(/^## /m).find(s=>s.indexOf("退出条件")===0)||"");
if(!exitText){console.error("NOT-EVALUATED: GOAL-926 body carries no 退出条件 section");process.exit(3)}
const m=/AC-(\d{4,})\.\.AC-(\d{4,})/.exec(exitText);
if(!m){console.error("NOT-EVALUATED: the 退出条件 section names no AC-<n>..AC-<n> range");process.exit(3)}
const lo=Number(m[1]),hi=Number(m[2]);
const ids=[];for(let i=lo;i<=hi;i++)ids.push("AC-"+i);
const missingRec=ids.filter(id=>!recs[id]);
if(missingRec.length){console.error("NOT-EVALUATED: "+missingRec.length+" exit-named AC record(s) absent from the store ("+missingRec.join(", ")+"): an absent record is not a draft one");process.exit(3)}
const statuses=ids.map(id=>({id,status:field(recs[id].fm,"status")}));
const unreadable=statuses.filter(s=>!s.status);
if(unreadable.length){console.error("NOT-EVALUATED: "+unreadable.length+" exit-named AC record(s) carry no parseable status: "+unreadable.map(s=>s.id).join(", "));process.exit(3)}
let branchNames=null;
const ls=cp.spawnSync("git",["-C",root,"ls-tree","-r","--name-only","refs/heads/goal/GOAL-926"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
if(ls.status===0)branchNames=new Set(String(ls.stdout||"").split(NL).filter(Boolean));
const IN=new Set(["active","achieved","needs-human"]);
const out=statuses.map(s=>{
  const crit=field(recs[s.id].fm,"criterion")||"";
  const toks=Array.from(new Set(crit.match(/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_.@\/-]+\.(?:mjs|cjs|js|ts)/g)||[]));
  return {ac:s.id,status:s.status,inScope:IN.has(s.status),carriers:toks.map(p=>({p,inCanonicalCheckout:fs.existsSync(path.join(root,p)),onGoalBranch:branchNames===null?null:branchNames.has(p)}))};
});
const bad=out.filter(o=>!o.inScope);
if(bad.length){console.error("UNMET: "+bad.length+" of "+out.length+" AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: "+bad.map(o=>o.ac+" status="+o.status+" carriers="+JSON.stringify(o.carriers)).join(" | "));process.exit(1)}
console.log(JSON.stringify({exitNamedAcs:ids.length,inScope:out.length,acReadings:out}));
```

### 六、四条臂的实跑读数（本轮，只读；命令 = `node -e "$(cat 程序)"`，cwd = 各夹具）

| 臂 | 夹具 | exit | 读数 |
|---|---|---|---|
| **红臂** | 权威 store（cwd=`/data/home/yale/work/quay`） | **1** | `UNMET: 6 of 9 AC(s) … AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] \| AC-1037 … AC-1038 … AC-1039 … AC-1040 … AC-1041`（六条全具名） |
| **绿臂** | `git init` 夹具，九条 `status: active` | **0** | `{"exitNamedAcs":9,"inScope":9,"acReadings":[…9 条…]}` |
| **逐条可分辨** | 同上夹具，只把 AC-1039 改回 `draft` | **1** | `UNMET: 1 of 9 … AC-1039 status=draft …` ⇒ 谓词按 AC 分辨，不是聚合常数 |
| **NOT-EVALUATED 臂** | `git init` 夹具，无 `goals/` | **3** | `NOT-EVALUATED: goal store absent at <dir>/goals` |

⇒ 这条判据**今天红、且红得具名**；它绿的唯一条件是九条离开 `draft`。⛔ 它不会因为「有 green」就变成空转：绿臂自带逐条表格，`onGoalBranch` 的三态（true / false / null）保证「查不了 goal 分支」不会被读成「不存在」。

### 七、边界、可证伪预测与三个假闭路

- **采纳本 AC 不会让充分性 verdict 变绿**，也不声称会：verdict 的语义输入是 (退出条件 + 范围节 + 在域 AC 的 id/title/expect)，新增一条 draft AC 不进在域集合。**若在六条仍 draft 时看到 `covered`，那是判官坏了，请停用而不是庆祝。**
- **可被证伪的预测**：AC-1067 被写入为 `active` 后，`sufficiencyCacheKey` 的输入变化 ⇒ `(GOAL-926, key)` 换实例 ⇒ `.quay/goal-sufficiency-followup.json` 的 `since` 重置 ⇒ 本 follow-up 机制会在下一个 judge+look 周期**再 spawn 一次**（本次实例的 `since` = `2026-12-25T03:31:56.507Z`，`filedAt` = `2026-12-25T03:49:45.367Z`，elapsed ≈ 17.8 min）。若届时没有再 file，说明机制不按此理解消费 body，应按此重判。
- **⛔ 三条假闭路，写明禁止**：① 用「新增一条 AC」消掉 `insufficient` 读数（本提案明确不声称做到，且结构上做不到）；② 放宽退出条件的证据门槛（把 `achieved` 改写成「有读数」）；③ 手工激活一条其 criterion 载体在它自己的求值根上也不存在的 AC。
- **真正解开的顺序**：先让激活闸读判据求值根（`§5 B1` 的第四点，代码面**已**由 `gap-goal927-acs-activation-refused-on-main-root`（needs-human，option (a)，GOAL-927 侧）提出，**一份修复同时解开 GOAL-926 与 GOAL-927**——硬规则 5b：同一机制只修一次），六条即可 `draft→active`；随后六条各自的 criterion 在 goal worktree 上求值并判定；最后 AC-1041 的报告由用户独立验证产出。本 AC 是把这条链的**第一环**变成会红的读数，不是替代任何一环。

<!-- dedup-ref -->
机制去重（按机制而非症状关键词；三个相邻但**不同对象**，均不合并）：

- `gap-goal926-draft-ac-set-invisible-to-sufficiency-judge`（**superseded**）：其 HUNK 1 的前提是「在域 AC 集合为空」，自 AC-1034/1035/1036 与 AC-1042/1043/1044 激活后已不成立；HUNK 2（七族定义）已随 `gap-goal926-ac1041-seven-family-expect`（done）落进 AC-1041 的 `expect`。原文不可采纳，本任务不重复它。
- `gap-goal926-exit-conditions-effectiveness-prerequisite`（**needs-human**，option (b)，改 GOAL-926 退出条件正文）：对象不同（正文追加 vs 新增判据 AC），且它的两处前提**今天已被证伪**——它逐字断言「六条载体今日树中不存在」与「今日六条无生产任务承接」，而本轮读数：六条载体在 `refs/heads/goal/GOAL-926`（tip `a17caa7f7`）上**全部存在**，六条承接任务（`gap-goal926-ac1033-claim-readiness-audit`、`-ac1037-lease-renewal-liveness`、`-ac1038-claim-settlement-recovery`、`-ac1039-shadow-decision-observation`、`-ac1040-multicheckout-validation-harness`、`-ac1041-multicheckout-evidence-report`）**全部 `done`**。⇒ 该提案若被逐字采纳，会把一句不真实的现状写进 goal 正文；它也没有识别出真正的成因（激活闸的载体解析根 ≠ 判据求值根）。本任务不与之并存为「同一个决定」。
- `gap-goal927-acs-activation-refused-on-main-root`（**needs-human**，option (a)，GOAL-927 侧建议 AC-1066）：**同一个代码机制、不同的 goal 对象**。它承接修复；本任务只提供 GOAL-926 自己的在域性读数。若人裁定「一条泛化到所有 active branch-mode goal 的判据就够」，那应当**合并到 AC-1066 的裁定里**并驳回本 AC——本任务对此持开放态度，并把它列为待裁项之一。

`task-granularity-advice.ts` 对本任务 Touches 的读数：`peers: []` / `mentions: []` / `substantiveInputs: []` ⇒ **none found**，无合并候选。

### Needs-Human

阻碍原因：GOAL-926 的退出条件第一句要求六条「载体只在 `goal/GOAL-926` 上」的 AC `achieved`，而激活闸按设计读主检出 ⇒ 合并前结构上不可达；这就是 `insufficient` 每轮复读（47/47）的成因，但今日**没有任何在域判据**把它变成具名读数。

要人裁定的三件事：

1. **采纳 / 驳回 §五 的 AC-1067 记录**（逐条在域性 + 两个根载体对照）。采纳后由执行者经 goal store 写入 `status: draft`，再由正常激活路径激活。
2. **是否改为「一条泛化的判据」**：`gap-goal927-acs-activation-refused-on-main-root` 已为 GOAL-927 建议 AC-1066。若人更愿意有一条覆盖**所有** active 且 `branch: true` 的 goal 的判据，则应把 AC-1066 泛化并驳回本 AC（避免同一机制两条判据）。
3. **`gap-goal926-exit-conditions-effectiveness-prerequisite` 如何处置**：它的两处前提今日已证伪（见上方机制去重段）。建议驳回或重写，而不是逐字采纳。

本任务 ⛔ 不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改任何 AC 记录、⛔ 不创建载体、⛔ 不派发工作。

## AC

- [ ] AC1｜**AC-1067 记录真的进了权威 goal store，八条子断言全真。** 取 `node packages/quay/bin/quay.js goal show AC-1067 --json`，断言：① `goal == "GOAL-926"`；② `status == "draft"`（本任务不激活它）；③ `criterion` 以 `node -e "` 开头且含 `git-common-dir` 与 `refs/heads/goal/GOAL-926` 两个字符串；④ `criterion` 与 §五 程序逐字一致（`sha256` 对比，差异须逐字列出）；⑤ `expect` 含 `Exit 3`、含 `inCanonicalCheckout`、含 `onGoalBranch` 三态说明、含「ATTAINABILITY only」句；⑥ `phase == "pre-merge"`；⑦ `timeoutMs >= 60000`；⑧ `goal show GOAL-926 --json` 的 `body` 与写入前 sha256 相等（本任务不改 goal 正文）。任一假 ⇒ exit 1。贴命令与八条实际取值。
- [ ] AC2｜**红臂在权威 store 上真的红，且红得具名。** 直接跑 §五 的 criterion（`node -e "…"`，cwd=主检出）：exit **1**，stderr 含 `UNMET:` 且**逐条**含 `AC-1033 `、`AC-1037 `、`AC-1038 `、`AC-1039 `、`AC-1040 `、`AC-1041 `（六条全中），并对其中至少一条同时出现 `"inCanonicalCheckout":false` 与 `"onGoalBranch":true`。贴完整 stderr 与 `echo $?`。若 exit ≠ 1 ⇒ 说明机制已变（激活闸已修）⇒ 记下实测值并**停止本节**，改按 AC3 的绿臂取证。
- [ ] AC3｜**绿臂可取假（不是恒红仪器）。** 在 `git init` 夹具里造 `goals/GOAL-926-*.md`（`status: active`，正文含 `## 退出条件` 一行 `AC-1033..AC-1041 全部 achieved`）与九条 `AC-1033..AC-1041` 记录（`status: active`），同一 criterion 在该夹具里 exit **0** 且 stdout 的 `exitNamedAcs == 9`、`inScope == 9`；再把其中一条改成 `status: draft` 重跑，exit **1** 且 stderr 只点名那一条。三条读数（夹具内容摘要 + 三次 exit + 两段 stdout/stderr 片段）贴进任务体。
- [ ] AC4｜**NOT-EVALUATED 臂三处都能取到，且永远不是 0。** ① 无 `goals/` 的 `git init` 夹具 ⇒ exit **3**；② `goals/` 里没有 GOAL-926 记录 ⇒ exit **3**；③ GOAL-926 正文的 `## 退出条件` 不含 `AC-<n>..AC-<n>` 区间 ⇒ exit **3**。三次读数贴进任务体；任一为 0 ⇒ exit 1。
- [ ] AC5｜**没有顺手翻任何状态、没有改任何别的记录。** 落库前后各取一次：`node packages/quay/bin/quay.js goal show GOAL-926 --json | sha256sum` 相等；六条（AC-1033/1037/1038/1039/1040/1041）的 `status` 仍为 `draft`；`git diff --stat -- goals/` 只列 `goals/AC-1067-*.md` 一个文件。三条读数贴进任务体。

## DoD

**真实落地 = 权威 goal store 里真的存在 `AC-1067` 这条记录、其 criterion 就是 §五 那份逐字程序、而**这份程序已经在真实 store 上红过一次（六条具名 + 两个根对照）并在夹具上绿过一次**——⛔ 不是「任务体里贴了一段待批的判据文本」，⛔ 不是「测试文件存在」，也⛔ 不是「verdict 变绿」。**

1. **落地对象**：`quay goal show AC-1067 --json` 读回的 `criterion` / `expect` 与 §五 逐字一致（AC1⑤/④ 的 sha256 相等），`goal == GOAL-926`，`status == "draft"`。
2. **判据不空转**：AC2 的红臂（真实 store，exit 1，六条具名）与 AC3 的绿臂（夹具，exit 0）+ 逐条可分辨（改一条 ⇒ 只点名那一条）都在本轮取得并贴出；AC4 的三次 exit 3 也在。
3. **可归因**：红臂 stderr 里每条 draft AC 都带自己的 `carriers` 数组，含 `inCanonicalCheckout` 与 `onGoalBranch` 两个字段 ⇒ 「为什么不可达」由读数本身回答，不需要人去读代码。
4. **⛔ 门槛未动、状态未翻**：GOAL-926 正文逐字未变（AC5 第一次读数相等）；六条 AC 仍 `draft`；没有激活、没有降门槛、没有新建载体；`git diff --stat -- goals/` 只有一个新增文件。
5. **诚实边界的落地形态**：AC-1067 的 `expect` 里保留「ATTAINABILITY only」那句（AC1⑤），使日后读它的人不会把它的绿当成六条自己的产品判决。

## Touches

- `tasks/gap-goal926-exit-named-acs-unattainable-pre-merge.md`
- `goals/AC-1067-goal926-exit-named-acs-in-scope-decidability.md`（new；人裁定采纳后经 goal store 写入，⛔ 本任务不创建）

无代码面：本提案不改 `plugin/`、`packages/` 或 `scripts/`。它指向的修复点是**既有的** `capabilityRefusalAt` 第三参数（`packages/quay/src/core/goal-store.ts:1161` 应像求值点 `:2066` 一样传判据求值根），该修复由 `gap-goal927-acs-activation-refused-on-main-root` 的裁定承接并自带测试。