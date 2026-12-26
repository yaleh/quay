---
id: gap-goal927-acs-activation-refused-on-main-root
title: GOAL-927 充分性 insufficient 的根因不在 AC 文本：五条具名 AC
  每轮被激活闸以「主检出缺载体」拒绝（同一判据的载体只存在于判据 worktree）⇒ 提 option (a) 新增
  AC-1066（闭集可判定性判据，今日红）；⛔ 不写 goal store、⛔ 不翻任何状态
status: superseded
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  goal: GOAL-927
  schema: execution
  superseded: true
  superseded_at: 2026-12-26
  superseded_by:
    - AC-1066
    - gap-goal927-branch-model-acceptance-carrier
  superseded_reason: 已采纳：创建 AC-1066（draft，GOAL-927，activation root）。载体任务 =
    gap-goal927-branch-model-acceptance-carrier。
---
**type:** proposal

## Proposal

**决策句（option (a)）**：为 GOAL-927 新增一条 `status: draft` 的 AC（建议编号 `AC-1066`——现存最大为 `AC-1064`、`AC-1065` 已被在飞提案 `gap-goal927-exit-condition3-final-independent-audit-uncovered` 预定 ⇒ 硬规则 8 不复用），把它落成一条自足的机械判据：GOAL-927 `## 退出条件` 点名的**每条** AC 必须已离开 `draft`（进入判据真正读的在域集合 `{active, achieved, needs-human}`），且判据**自己现在**并排读出「该 AC 的载体在它自己的判据求值根上可解析」与「同一载体在主检出——激活闸读的那棵树——上缺席」两个量，从而把「五条具名 AC 均须达成」这一句今天**不可达**的真正机制（激活闸的载体解析根 ≠ 判据求值根）变成一条会红的读数，而不是再加一条同样进不了在域集合的影子 AC。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不激活 AC-1052..AC-1056、⛔ 不改它们的 criterion/expect、⛔ 不降任何证据门槛。

### 一、本轮读数（2026-12-25 重取；cwd=`/data/home/yale/work/quay`，判据 worktree=`/home/yale/work/quay-worktrees/goal-GOAL-927`）

**R1｜在域集合仍只有三条计量 AC；退出条件点名的五条全是 `draft`（在域外）。**

```
goal_list GOAL-927 →
  AC-1052 draft / AC-1053 draft / AC-1054 draft / AC-1055 draft / AC-1056 draft
  AC-1057 superseded / AC-1059 achieved / AC-1062 achieved / AC-1064 achieved
round 12 ts=2026-12-25T02:40:24.240Z
  goal-sufficiency {"sufficiency":{"goal":"GOAL-927","verdict":"insufficient"}}  reason="sufficiency=insufficient（在域 AC 3 条）"
.quay/goal-sufficiency-followup.json entries["GOAL-927"] =
  {"key":"ace656087b13cf516c5ad9ec52f5167f910b3368744f05c44aa42a8c682f31f2",
   "since":"2026-12-25T02:23:28.383Z","filedAt":"2026-12-25T02:40:01.617Z"}
```

在域口径 = `plugin/scripts/goal-driver.ts` 的 `inScopeAcsOf` = `{active, achieved, needs-human}`（`serve-goal-card.ts:62` 逐字转述同一口径）⇒ 五条 `draft` 一条都不入域，判官 `buildSufficiencyPrompt` 的 `(id,title,expect)` 列表里那五个 id **一次都不出现**。

**R2｜驱动自己的读数：五条每轮被判 `activate`，五条每轮激活失败——不是没人管，是被拒。**

```
goal-ring.flips（round 12，逐字，五条同形）：
 {"id":"AC-1052","to":"active","ok":false,
  "reason":"write exit 2: goal-store: write failed: cannot activate AC-1052: criterion-capability-unevaluable:
            criterion refused BEFORE execution — it is not a reading.
            uncertifiable-executed-artifact: scripts/analysis/goal927…"}

goal-ring.activationBlocked（round 12，逐字）：
 {"ac":"AC-1052","goal":"GOAL-927","cause":"criterion-capability-unevaluated",
  "storeCode":"criterion-capability-unevaluable",
  "missingCarriers":["scripts/analysis/goal927-branch-model-acceptance.mjs"],
  "rules":["uncertifiable-executed-artifact"],"carrierReading":"judged", …}
```

**R3｜那条拒绝是误判：同一个 Core 判定函数在两个根上给出相反结论（直接 `import`，只读）。**

```
$ node --experimental-strip-types -e '…judgeCriterionCapability("node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant",{root})'
/data/home/yale/work/quay                     => {"capability":"not-evaluated","code":"criterion-capability-unevaluable",
                                                 "reasons":[{"rule":"uncertifiable-executed-artifact",
                                                             "detail":"scripts/analysis/goal927-branch-model-acceptance.mjs", …}]}
/home/yale/work/quay-worktrees/goal-GOAL-927  => {"capability":"read-only","code":null,"reasons":[]}
```

文件事实（同一轮）：主检出该路径 `ABSENT`；判据 worktree 的 `git ls-tree HEAD` = `100644 blob 880929b4f82e96b3dbe7cf4cb0f700eea519aa6d`（worktree HEAD `2f071f817d52c066badee21e7d7b35bf370322ac`）。**载体不是不存在，它只在判据真正运行的那棵树上。**

**R4｜机制落点：同一条判据，激活闸读主检出、求值走判据 worktree。**

```
packages/quay/src/core/goal-store.ts:1154  const gateRoot = resolveGitRoot(goalDir) ?? path.dirname(goalDir);   ← 激活闸（P6 能力闸 + 可评估闸）
packages/quay/src/core/goal-store.ts:1177  runAcceptance({ command: criterionCmd, cwd: gateRoot, … })            ← 激活时跑判据也用 gateRoot
packages/quay/src/core/goal-store.ts:2066  const gateCwd = criterionCwdFor(…)                                   ← goal gate 求值点用判据根
```

这是硬规则 5b 的形态，不是「另一个新机制」：`gap-goal-branch-criteria-evaluated-on-goal-worktree`（done）把 **三个求值点**（gate CLI / I5 `checkAchievedFailing` / `sweepFrozen`）接到了 `criterionCwdFor`，`orchestration/SPEC-goal-branch-2026-10-03.md` §5 B1 也逐字只写「3 个求值点」——**激活闸那一处不在那三个里**，于是「修好了求值根」没有覆盖「激活根」。这条与 SPEC 的人裁定直接冲突：§1 ⑮「并入前必须能试用」、⑱「pre-merge AC 未全部 achieved ⇒ 拒绝（并入）」——pre-merge AC 必须先达成，达成必须先入域，入域必须先激活，而激活今天恒被拒 ⇒ 死锁；GOAL-927 的五条全是 `phase: pre-merge`。

**R5｜提议的判据实跑（今日红 / 正控绿 / 输入不可读 exit 3 三条臂都取到）。**

```
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh -c "<§四 的 criterion 原文>"
UNMET: 5 of 5 AC(s) named in GOAL-927 exit conditions are still draft, so the sufficiency judge cannot see them
       (in-scope = active/achieved/needs-human); the reading shows each is decidable in its own criterion root
       yet absent from the root the activation gate reads: {"named":5,"store":"/data/home/yale/work/quay/goals",
       "criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":5,
       "draft":[{"id":"AC-1052","decidableWhereItRuns":true,"absentFromActivationRoot":true,
                 "carriers":[{"path":"scripts/analysis/goal927-branch-model-acceptance.mjs",
                              "inMain":false,"inCriterionRoot":true}]},
                … AC-1053 / AC-1054 / AC-1055 / AC-1056 同形 …],"missing":[]}
EXIT=1

正控（临时真 git 夹具：GOAL-927 记录 + 一条 active 的具名 AC + 其载体存在）：
{"named":1,"store":"/tmp/…/green/goals","criterionRoot":"/tmp/…/green","draftCount":0,"draft":[],"missing":[]}   EXIT=0

不可读控制（无 git / 无 goals/）：
NOT-EVALUATED: git worktree list unreadable, so the authoritative store and the AC criterion root cannot be resolved   EXIT=3
```

**R6｜判据读的是权威载体，不是判据 worktree 的副本**：`status` 与 `criterion` 一律从 `git worktree list` 的**首个条目**（主检出）下的 `goals/` 读，载体存在性才分别对主检出与判据 worktree 求值。否则同一判据会在两份 `goals/` 上读到不同状态（goal 分支上的副本落后于权威 store），那是另一个「读数取错载体」的缺陷。

**R7｜本轮没有动任何状态面**：§七 冻结的六个 sha256 与 `git log -1 -- goals/` 在本任务写盘后应逐字相等。

### 二、未被覆盖的是哪一句（逐字）

GOAL-927 `## 退出条件` **第一句**，逐字（整行，取自 `goals/GOAL-927-…md`）：

> AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成；不得以子任务 done 或分支已合并替代。

**为什么现有在域 AC 集合不覆盖它**：在域的只有 AC-1059（按实测成本标定 record timeoutMs）、AC-1062（计量器以 exit 3 表达「无法评估」）、AC-1064（timeoutMs 读数必须键在真实 child-process 调用集上）——三条的 id/title/expect 全部只谈**计量器自身的计时、退出码与字面量卫生**，五个具名 id 一次都不出现。**而且这一句今天不只是「没有被 AC 覆盖」，它是「结构上不可能被覆盖」**：五条 AC 连 `active` 都进不去（R2/R3/R4），因此任何「让它们进在域再达成」的路线都被同一个误判堵住；这也解释了为什么本 Goal 的判定会跨过一整个 judge+look 周期停在同一个 `insufficient` 上。

### 三、为什么提议的判据覆盖它（逐词对应）

| 退出条件里的词 | AC-1066 的具名取值 |
|---|---|
| AC-1052 … AC-1056（具名集合） | id 集合从 GOAL-927 记录 `## 退出条件` 原文解析（⛔ 不硬抄五条；退出条件增删时判据自动跟随） |
| 「均须由各自真实执行的 criterion 达成」 | 每条具名 AC 必须已离开 `draft`（`status ∈ {active, achieved, needs-human}`）——这是判官能看见它、进而能判它的**唯一入口**；判据逐条打印 status，⛔ 不折成布尔 |
| 「各自真实执行的 criterion」 | 对每条具名 AC，从它自己的 `criterion` 里抽出被执行的路径载体，并**分别**在「它的判据求值根」与「激活闸读的主检出」上求值（`inCriterionRoot` / `inMain`），把误判的两个分量并排摊开 |
| 「不得以子任务 done 或分支已合并替代」 | 判据**一个字节都不读**任务状态、分支合并、`statusLog`；它只读 AC 记录与两棵树的文件存在性 ⇒ done/merge 无法让它变绿 |
| 缺失 / 陈旧 / 未执行 / 篡改证据不得通过 | 具名 AC 记录缺席 ⇒ exit 1 并点名；`goals/` / 退出条件节 / 具名 id / worktree 列表任一不可读 ⇒ exit 3（⭐ 独立第三态，⛔ 永不 exit 0），所以「读不到」不会与「合格」同形（硬规则 3b） |

**⛔ 诚实边界（硬规则 3b，必须与提案一起读）**：AC-1066 判的是**闭集可判定性**（五条是否离开 draft + 载体在两个根上的并排读数），**不是**五条的产品判决。五条各自是否 pass 仍由 AC-1052..AC-1056 自己的 criterion 决定；「达成 + 出处绑定」那一半由在飞 `gap-goal927-exit-condition1-ac-closure-provenance-uncovered` 提议的 AC-1061 承接。本 AC 不替代它，也不替代 AC-1056 对退出条件第四句的承接；它是那些承接**能不能进入在域面**的前置读数。

### 四、提议的 AC 全文（人裁定采纳后按此写入 goal store；⛔ 本任务不创建）

```yaml
id: AC-1066
title: GOAL-927 退出条件点名的每条 AC 必须已离开 draft，且判据须并排读出「它在自己的判据求值根上可判定」与「载体在激活闸读的主检出上缺席」
status: draft
kind: criterion
goal: GOAL-927
criterion: node -e 'const fs=require("fs"),path=require("path"),cp=require("child_process");const NL=String.fromCharCode(10);function ne(m){console.error("NOT-EVALUATED: "+m);process.exit(3)}let works=[];try{const o=cp.execFileSync("git",["worktree","list","--porcelain"],{encoding:"utf8",timeout:20000});works=o.split(NL).filter(x=>x.startsWith("worktree ")).map(x=>x.slice(9))}catch(err){works=[]}if(works.length===0)ne("git worktree list unreadable, so the authoritative store and the AC criterion root cannot be resolved");const mainRoot=works[0];const store=path.join(mainRoot,"goals");let gf;try{gf=fs.readdirSync(store).filter(f=>/^GOAL-927[-.].*[.]md$/.test(f))[0]}catch(e){ne("authoritative goals/ unreadable under "+mainRoot+": "+e.message)}if(!gf)ne("GOAL-927 record absent under "+store);const L=fs.readFileSync(path.join(store,gf),"utf8").split(NL);let s=-1;for(let i=0;i<L.length;i++){if(/^##[ \t]*.*(退出条件|Exit conditions)/.test(L[i])){s=i;break}}if(s<0)ne("GOAL-927 record has no exit-conditions section");let e=L.length;for(let i=s+1;i<L.length;i++){if(/^##[ \t]/.test(L[i])){e=i;break}}const named=[...new Set((L.slice(s+1,e).join(NL).match(/AC-[0-9]+/g)||[]))].sort();if(named.length===0)ne("GOAL-927 exit conditions name no AC id");const goalId=(gf.match(/^GOAL-[0-9]+/)||["GOAL-927"])[0];const hits=works.filter(p=>path.basename(p)==="goal-"+goalId);const evalRoot=hits.length===1?hits[0]:mainRoot;const CARRIER=/(?:^|[\s"`])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+[.](?:mjs|cjs|js|ts|sh|py))(?=$|[\s"`])/g;const rows=[];for(const id of named){const f=fs.readdirSync(store).filter(x=>x.startsWith(id+"-")&&x.endsWith(".md"))[0];if(!f){rows.push({id:id,status:"missing-record",carriers:[]});continue}const t=fs.readFileSync(path.join(store,f),"utf8");const status=((t.match(/^status:[ \t]*([A-Za-z-]+)/m)||[])[1])||"(none)";const crit=((t.match(/^criterion:[ \t]*([^\n]*)/m)||[])[1])||"";const carriers=[...new Set(Array.from(crit.matchAll(CARRIER),m=>m[1]))];rows.push({id:id,status:status,carriers:carriers.map(c=>({path:c,inMain:fs.existsSync(path.join(mainRoot,c)),inCriterionRoot:fs.existsSync(path.join(evalRoot,c))}))})}if(rows.every(r=>r.carriers.length===0))ne("no AC named in GOAL-927 exit conditions executes a path carrier, so this criterion would measure nothing");const draft=rows.filter(r=>r.status==="draft");const missing=rows.filter(r=>r.status==="missing-record");const out={named:rows.length,store:store,criterionRoot:evalRoot,draftCount:draft.length,draft:draft.map(r=>({id:r.id,decidableWhereItRuns:r.carriers.length>0&&r.carriers.every(c=>c.inCriterionRoot),absentFromActivationRoot:r.carriers.length>0&&r.carriers.every(c=>!c.inMain),carriers:r.carriers})),missing:missing.map(r=>r.id)};if(missing.length){console.error("UNMET: named AC record(s) absent from the authoritative store: "+missing.map(r=>r.id).join(",")+" | "+JSON.stringify(out));process.exit(1)}if(draft.length){console.error("UNMET: "+draft.length+" of "+rows.length+" AC(s) named in GOAL-927 exit conditions are still draft, so the sufficiency judge cannot see them (in-scope = active/achieved/needs-human); the reading shows each is decidable in its own criterion root yet absent from the root the activation gate reads: "+JSON.stringify(out));process.exit(1)}console.log(JSON.stringify(out));'
expect: Exit 0 only when every AC id named in GOAL-927's own `## 退出条件` section has left draft (status ∈ {active, achieved, needs-human} — the set the sufficiency judge actually reads) and each named AC's executed carrier resolves in that AC's own criterion root; exit 1 enumerates every named AC still draft together with, per carrier, whether it resolves in the main checkout (the tree the activation gate reads) versus the AC's criterion root, and names any named record absent from the authoritative store; exit 3 when the record, its exit-conditions section, the named ids, the worktree list, or every named criterion's carrier cannot be read — so an unreadable input is never recorded as a satisfied closure set. Today all five are draft while their single carrier resolves only on the criterion worktree, so this is red.
origin: GOAL-927 退出条件第一句（本任务 §二 逐字引用）今天不是「没有被 AC 覆盖」，而是「结构上不可能被覆盖」：在域集合只有 AC-1059/AC-1062/AC-1064 三条计量 AC，五条具名 AC 全 draft（goal_list 读数）；而驱动每轮都判它们 activate、每轮都激活失败（goal-round.jsonl round 12 的 flips 五条 ok:false + activationBlocked 的 missingCarriers=["scripts/analysis/goal927-branch-model-acceptance.mjs"]、carrierReading="judged"）。同一个 Core `judgeCriterionCapability` 在主检出上返回 not-evaluated/uncertifiable-executed-artifact、在 goal-GOAL-927 判据 worktree 上返回 read-only（本轮两臂实测）⇒ 拒绝是误判。落点：goal-store.ts:1154 `gateRoot=resolveGitRoot(goalDir)` 与 :1177 `runAcceptance({cwd: gateRoot})` 是激活闸与激活跑判据的根，而 :2066 `gateCwd=criterionCwdFor(…)` 才是求值根；`gap-goal-branch-criteria-evaluated-on-goal-worktree`（done）只接了三个求值点（SPEC §5 B1 逐字），激活那一处未覆盖（硬规则 5b）。本次由 goal-sufficiency follow-up 立案；AC 先 draft（与 AC-1052..AC-1056 同形），⛔ 不造恒红/恒绿 stub。
timeoutMs: 60000
```

（`timeoutMs: 60000` 是必须声明的：判据经 `execFileSync` 起 `git`，落进 AC-1064 的 `CALL` 谓词；实测成本约 150 ms ⇒ 远低于 AC-1059 的 60% 标定线。编号说明：`AC-1061` 已归 GOAL-926（`gap-goal927-exit-condition1-…` 建议的 `AC-1061` 与它相撞），`AC-1057` 也已占用 ⇒ 本条只能取 `AC-1066`。）

### 五、为什么不与三条在飞提案重复（也⛔ 不与它们互为前置）

<!-- dedup-ref --> 相邻但在飞的三条提案各自承接**别的句子**，且它们的产物都进不了在域面：`gap-goal927-exit-condition1-ac-closure-provenance-uncovered`（needs-human）承接第一句的**达成与出处**（点名 id 须 achieved 且带 `treeSha` 的 pass 事件晚于 `activatedAt`）；`gap-goal927-exit-condition2-matrix-round-binding-uncovered`（needs-human）承接第二句的**跨臂同轮同身份绑定**（`--bind`）；`gap-goal927-exit-condition3-final-independent-audit-uncovered`（needs-human）承接第三句的**终局独立审计**。本任务不重述它们任何一条的判据，也不提议改退出条件文本。

本任务补的是它们共同缺的那一块：**五条具名 AC 能不能进入在域面**。三条提案自身也承认这条缺口（第一条 §五：「与 AC-1052..AC-1056 一样以 draft 立案 ⇒ 它同在域外」，并列出「把本条与/或五条激活进在域集合」为唯一出路），但没有一条指出**激活为什么恒失败**——它们把激活当作纯人工动作，而驱动其实每轮都在做、每轮都被误判拒绝。因此：它们若被采纳并激活，判据仍要等五条达成；本条的判据在五条**一离开 draft** 就转绿，并且今天的红**逐条点名**「载体在求值根有、在激活根无」这个原因。另：`gap-goal926-exit-conditions-effectiveness-prerequisite`（needs-human）是 **GOAL-926** 的 option (b)，对象与机制都不同（它改退出条件文本，本条新增一条 GOAL-927 AC 且⛔ 不改文本）；`gap-goal-ac-timeout-calibration-derived-from-measured-cost`、`gap-goal927-ac-record-timeoutms`、`gap-meta-goals-ac-1052` 均已 done，且只谈各 AC 的 `timeoutMs` 声明，⛔ 不涉激活根。

`task-granularity-advice.ts --touches tasks/gap-goal927-acs-activation-refused-on-main-root.md --touches goals/AC-1066-goal927-named-acs-in-scope-decidability.md --json` ⇒ `{"evaluated":true,"peers":[],"mentions":[]}`：无合并候选。

### 六、采纳/驳回各自的可执行后果（供人裁定）

1. **采纳 AC-1066 是一条 draft AC ⇒ 它单独不会改变 verdict**（与第一条提案同样的诚实边界）：它自己也是 draft，`inScopeAcsOf` 不收。要让 `insufficient` 变成别的读数，只有两条路，且**都归人**：
   - **① 修激活根**（推荐，且是**一条派生**而不是新机制）：把激活闸（`goal-store.ts:1154`）与激活跑判据（`:1177`）的根改成与求值点同一个 `criterionCwdFor`；此后五条激活闸即放行，AC-1052..AC-1056 由各自真实的 criterion 判决（红就是红，那是它们自己的事），退出条件第四句也随 AC-1056 一并在域。
   - **② 影子 AC 路线**：三条在飞提案与本条都写成自足内联 `node -e`（无外部载体），因此它们**可以**被激活；但采纳四条影子 AC 仍需人各激活一次，且五条具名 AC 仍停在 draft——它的代价是「退出条件点名的五条」永远不由自己达成。
2. **驳回并给可执行替代**：请指明「五条具名 AC 的激活根」由哪条任务承接（若裁定不改激活根，等于明确接受「具名 AC 在 draft 期间 `insufficient` 是预期读数」，此时本条与三条在飞提案都应在同一裁定里被引用，避免下一轮重复论证）。
3. **⛔ 本任务不做的事**：不写 goal store、不激活任何 AC、不改退出条件、不改 `goal-store.ts`、不撤 AC-1056、不派发工作。

### 七、冻结读数（供裁定后复算；⛔ 本任务不改它们）

```
sha256（2026-12-25 本轮）
6dbfbb3c0fc467ed60735020ac33ba9f8bfac5b229a9dc931246b696976804ee  goals/GOAL-927-quay-git-分支模型闭环-初始化完成与持续执行均保证落地基线-主检出写面分离.md
55a2e80d0e02f53ae47c51b4d98b1c9ec40d6c93c497b9ad7fed61db451d8f01  goals/AC-1052-…md
e9744a81efe1d015b3cd4aa8b34e020903a6c1746427b5ac7556b8d0e0fb0154  goals/AC-1053-…md
0fed54c90d529798a6a0c762e4944fd7260d8ec27987d6b626f67f87a8a36027  goals/AC-1054-…md
7d545454aff6cad1c43515c582a659aa2114994bbb3efc0f5f1200ce99857a89  goals/AC-1055-…md
7d199a86717cd3ece3d7c1bb07e518922ebe586b604bcc48624300c55952fffe  goals/AC-1056-…md

git log -1 -- goals/  →  ff0600f13 2026-12-25T09:35:32+08:00  goals: AC-1064 status active→achieved by cli:604765
```

## AC

- [ ] AC1｜**决策句唯一且可整行匹配。** `awk '/^## Proposal$/{f=1;next} f&&NF{print;exit}' tasks/gap-goal927-acs-activation-refused-on-main-root.md` 的输出逐字等于决策句，且该行整行在任务体中恰好出现一次（`grep -cxF "<该行>"` = 1；⛔ 用 `-x` 整行口径，正文里对它的引用会破坏 `-c` 计数）。（贴命令与输出。）
- [ ] AC2｜**§二 的逐字引用与权威记录逐字一致，且在本卷只出现一次。** `grep -cF "AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成；不得以子任务 done 或分支已合并替代。" goals/GOAL-927-*.md` ≥ 1 且对 `tasks/gap-goal927-acs-activation-refused-on-main-root.md` 的同一 `-cxF` 计数 = 1。（贴三条命令与输出。）
- [ ] AC3｜**§四 的 YAML 可被 goal store 原样接收。** 一条 `node -e`：抽取 §四 唯一 `yaml` 代码块，要求九键齐备（`id`=AC-1066 / `title` / `status`=draft / `kind`=criterion / `goal`=GOAL-927 / `criterion` / `expect` / `origin` / `timeoutMs`=正整数），`criterion` 单行、含 `execFileSync(`（⇒ 必须自带 `timeoutMs` 才能过 AC-1064）、不含裸 `exit` 而无 stderr 文本的行；打印 `AC3 PASS` 且 exit 0。（贴脚本与输出。）
- [ ] AC4｜**判据三臂都实跑过，且存的字节就是跑的字节。** 用 AC3 解析出的 `criterion` 原文经 `sh -c`：①在 `/home/yale/work/quay-worktrees/goal-GOAL-927` 上 ⇒ `EXIT=1` 且 stderr 点名全部五个 id 与 `"inCriterionRoot":true,"inMain":false`；②在临时真 git 夹具（GOAL-927 记录 + 一条 `active` 具名 AC + 其载体存在）上 ⇒ `EXIT=0`；③在无 `goals/` 的目录上 ⇒ `EXIT=3`。任一不符 ⇒ 把差异写进任务体并**保持未勾**。（贴三段命令与输出。）
- [ ] AC5｜**⛔ 本任务没有动状态面（对 §七 复算）。** 六个 `sha256sum` 与 §七 逐条相等；`git log -1 --format='%h %cI %s' -- goals/` 与 §七 相同；`git status --porcelain goals/` 为空。任一不等 ⇒ exit 1 并把差异写进任务体。（贴复算输出。）
- [ ] AC6｜**非重复声明可机核，且不制造伪前置。** `grep -c '^<!-- dedup-ref -->' tasks/gap-goal927-acs-activation-refused-on-main-root.md` = 1，且该段落逐字含三条在飞任务的 id；`node --experimental-strip-types plugin/scripts/ready-pool-check.ts --json` 中本任务条目的 `prosePrereqGap` 为空数组（或本任务不在 `candidates[]`）。（贴命令与输出。）
- [ ] AC7｜**人的裁定已逐字记回本任务体**（采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一），并写明「五条具名 AC 的激活根」由哪条任务承接或明确不修；该行只能由人写入（待外部）。

## DoD

**真实落地 = 人作出了可留痕的裁定，并且该裁定对「五条具名 AC 的激活根」给出了可执行去向（改 `goal-store.ts` 激活点 / 由某条具名任务承接 / 明确不修并接受 draft 期间 `insufficient`）** —— ⛔ 不是「任务体里写了一段待批的建议文本」就算完。

1. **裁定对象可核**：人对 §四 的 AC 文本作了 采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一，裁定文字逐字记回本任务体（引用 §一 R1/R2/R3/R4 与 §三）。
2. **拟被裁定的文本可用**：AC3 / AC4 的读数为真 —— 不接受「看起来像判据」的散文，也不接受只在夹具里绿、在真判据 worktree 上给不出具名红的文本。
3. **若采纳**：`goal_get AC-1066` 可读回且 `status: draft`；同一裁定写清 ①是否与 AC-1052..AC-1056 一并激活，②「激活根」由哪条载体任务改（本条⛔ 不代写该任务）。
4. **若裁定走「影子 AC」路线**：同一裁定必须同时引用三条在飞提案与本条，并写下它们各自的激活动作 —— 否则四条 draft AC 并列而 verdict 不变，等同于没裁定。
5. **⛔ 不越权**：全程未写 goal store、未翻任何 GOAL/AC 状态、未激活任何 AC、未改退出条件、未改 `goal-store.ts`、未撤 AC-1056、未派发工作；AC5 的复算与 `goals/` 空 diff 是这条的证据。

## Dark axis (ADR-007)

- L_G / L_D：仍暗，且**刻意保持**。本任务只新增一条任务记录与一段提案文本，不新增/移动生产模块或依赖边；若采纳，AC-1066 的判据是内联 `node -e`（权威 goal store + 只读 git + 两棵树的 `existsSync`），**不新增** `plugin/scripts/*.ts` ⇒ 不触发 capability-catalog / outline / laydown 三道注册闸。
- L_T：这正是本条要补的暗面 —— 今天没有任何量把「五条 AC 还没实现」与「五条 AC 实现了、但激活闸读错了树所以永远进不了在域」区分开：两种情形在 `goal-round.jsonl` 上都是同一行 `sufficiency=insufficient（在域 AC 3 条）`（硬规则 4b/9：守与不守同形）。

## Touches

- `tasks/gap-goal927-acs-activation-refused-on-main-root.md`
- `goals/AC-1066-goal927-named-acs-in-scope-decidability.md`（new）(人裁定采纳后新建；本任务 ⛔ 不创建)

无代码面：本提案不改 `plugin/`、`packages/` 或 `scripts/`；它把激活根这一处的修复指向**既有的** `criterionCwdFor` 派生（`packages/quay/src/core/goal-store.ts`），由裁定后的载体任务承接并自带其测试文件。
