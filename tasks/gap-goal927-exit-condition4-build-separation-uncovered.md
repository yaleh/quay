---
id: gap-goal927-exit-condition4-build-separation-uncovered
title: GOAL-927 充分性 insufficient（在域 AC = 三条计量卫生 AC）：退出条件第四句「真实 build
  只作为单独产物步骤，测试消费预构建产物、不嵌套 build」无任何在域 AC 的 criterion 承接，唯一文本认领者 AC-1056 是 draft
  且在激活根不可认证 ⇒ 提 option (a) 新增 AC-1068（内联 node -e，三态，今日 exit 3、夹具红绿可辨）；⛔ 不写 goal
  store、⛔ 不翻任何状态
status: superseded
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
  superseded: true
  superseded_at: 2026-12-26
  superseded_reason: 已采纳：创建 AC-1068（draft，GOAL-927，build separation）。载体任务 =
    gap-goal927-branch-model-acceptance-carrier。
  superseded_by:
    - AC-1068
    - gap-goal927-branch-model-acceptance-carrier
goal_ac: AC-1056
---
**type:** proposal

## Proposal

**决策句（option (a)）**：为 GOAL-927 新增一条 `status: draft` 的 AC（建议编号 `AC-1068`——现存最大为 `AC-1064`，`AC-1065`/`AC-1066` 已被在飞提案 `gap-goal927-exit-condition3-final-independent-audit-uncovered` / `gap-goal927-acs-activation-refused-on-main-root` 预定，`AC-1067` 已被在飞提案 `gap-goal926-exit-named-acs-unattainable-pre-merge` 预定 ⇒ 硬规则 8 不得复用），把 GOAL-927 `## 退出条件` **第四句**——「真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build」——落成一条**活在真实载体上的三态机械判据**：它在判据求值根上静态判定「build 只发生在独立产物步骤里、消费方一个 build 调用点都没有」（按调用位置，不按关键词），并把「这一轮的预构建产物就是那次 build 产出的那一个、且 build 之后没有任何阶段重建它」绑到真实 sha256 与真实 `generatedAt` 上。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改 AC-1052..AC-1064 的 criterion/expect、⛔ 不降任何证据门槛。

### 一、本轮读数（2026-12-25 重取；cwd=`/data/home/yale/work/quay`；判据 worktree=`/home/yale/work/quay-worktrees/goal-GOAL-927`）

**R1｜在域集合仍是三条「计量卫生」AC；退出条件点名的五条全 `draft`（在域外）。**

```
goals/ 逐文件读 status（GOAL-927）：
  AC-1052 draft / AC-1053 draft / AC-1054 draft / AC-1055 draft / AC-1056 draft
  AC-1057 superseded（被 AC-1064 取代） / AC-1059 achieved / AC-1062 achieved / AC-1064 achieved
在域口径 = plugin/scripts/goal-driver.ts 的 inScopeAcsOf = {active, achieved, needs-human}
⇒ 在域 = {AC-1059, AC-1062, AC-1064}，三条都只谈计量器自身的计时/退出码/字面量卫生。
```

**R2｜这一句唯一的「文本认领者」是 AC-1056 的 `expect`，而它进不了在域集合，也不在激活根上可认证。**

`grep -ln "nested build\|noNestedBuild\|不嵌套" goals/AC-*.md` ⇒ **只有** `goals/AC-1056-…md`。它的 `expect` 逐字含 `Build is an explicit real artifact-producing step outside automated tests; tests consume prebuilt artifacts without nested build.`——但 AC-1056 是 `draft`（R1），且在域外。**它为什么出不了 draft**，我用本仓自己的判定函数复算了一次：

```
$ node --experimental-strip-types -e '… judgeCriterionCapability(<AC-1056 criterion>, {root})'
AC-1056 criterion = node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped
/data/home/yale/work/quay                    => {"capability":"not-evaluated","code":"criterion-capability-unevaluable",
                                                "reasons":["uncertifiable-executed-artifact:scripts/analysis/goal927-branch-model-acceptance.mjs"]}
/home/yale/work/quay-worktrees/goal-GOAL-927 => {"capability":"read-only","code":null,"reasons":[]}
```

⇒ 激活闸读的那棵树（主检出）上该载体不存在（`ls` 实测 ABSENT；`git ls-tree goal/GOAL-927` 有），于是 AC-1056 每轮 `activate` 都被 `criterion-capability-unevaluable` 拒。**同一个死锁在飞提案 `gap-goal927-acs-activation-refused-on-main-root` 已在 AC-1052 上记过；本条不重复那个论点，只用它证明一件事：一句只写在 draft AC 的 `expect` 里的散文，不是判官能看见的覆盖。**

**R3｜AC-1056 自己的 `criterion` 根本不测量这一句。** 我逐行读了它唯一的计量器 `scripts/analysis/goal927-branch-model-acceptance.mjs` 的 `runShippedArm()`（`:1244-1420` 区间）：它对产物的全部要求是「`plugin/vendor/quay/dist/quay.js` 存在」+「每个 scenario 的后置状态/退出码/只读性」；它关于 build 只有两条**缺失**行（`arm:shipped:missing-prebuilt-is-not-evaluated` `:1529`、`arm:shipped:missing-prebuilt-exit-3` `:1535`）。`buildIdentityForArm()`（`:1354-1380`）对 `shipped` 臂只记录 `{kind:"prebuilt-in-tree", note:"… ⛔ no build is run here", files:[{sha256}]}`——**记录了一个 sha，但不断言该 sha 由一次独立 build 产出、也不断言之后没人重建过它**。所以「AC-1056 的 expect 覆盖第四句」这一说法，在 `criterion` 层是空心的：`expect` 是散文，判据不读它。

**R4｜唯一活着的「不嵌套」读数是 producer-era 冻结证据，由一条**测试**断言，不是 AC 判据。** `docs/evidence/goal927/shipped-entry.json`（tracked，goal/GOAL-927）里有 `noNestedBuild:{rebuiltByBuildStage:true,unchangedAfterBuild:true,mtimeUnchangedAfterBuild:true}`（我读了该文件：三个键逐字 true，被测对象是 `packages/quay/dist/quay.js`，`identity.build.core.sha256=b5f99b98401e…`）。断言它的是 `plugin/test/goal927-shipped-branch-model.test.mjs:153-156`，而同一文件 `:151` 自己标了 `"a producer-era reading (era verified against git above); ⛔ not the current vocabulary"`。而且**该测试文件在主检出上整份不存在**（`ls` 实测 ABSENT-IN-MAIN，只在 goal worktree 上）。⇒ 一份冻结的前代读数 + 一条不在主检出上的测试，等于没有任何 AC 判据在「本轮」测这一句。

**R5｜今日真实产物状态本身就是退出条件禁止的「陈旧/不匹配」，而没有一条 AC 读它。**

```
主检出 plugin/vendor/quay/dist/quay.js：存在，sha256=85b13524c906…，mtime=2026-12-16 21:52:49（9 天前）
判据 worktree plugin/vendor/quay/dist/quay.js：ABSENT
冻结载体记录的「那次 build 的产物」identity.build.core.sha256 = b5f99b98401e…（packages/quay/dist/quay.js）
两个文件均 untracked（git ls-tree HEAD / goal/GOAL-927 计数均为 0）
```

⇒ 手上这个 bundle **不是**记录里那次 build 产出的那一个（`85b13524…` ≠ `b5f99b98401e…`），而它比 goal 分支落后 117 个提交。这正是第四句要挡的东西，今天却是无人读的状态。

**R6｜提议判据的臂矩阵（本轮全部实跑；criterion 为单行内联 `node -e`，无单引号）。**

| 臂 | 载体 | exit | 逐字读数（截断） |
|---|---|---|---|
| 正控 | `/tmp` 真 git 夹具（三个载体 + build 产出的 prebuilt + `generatedAt`=实现提交+60s） | **0** | `{"separateBuildStep":{"producerSites":7,"outsideStageBuild":0},"consumersSpawnNoBuild":["meter","test"],"noNestedBuild":{…true,true,true}}` |
| 负控①「消费方自己 build」 | 夹具里给 meter 的 `runShippedArm` 插一行 `execFileSync("bash",["packages/quay/scripts/build-dist.sh"])` | **1** | `UNMET: … scripts/analysis/goal927-branch-model-acceptance.mjs spawns a build (1 call line(s)): …` |
| 负控②「build 跑到独立步骤之外」 | 夹具里给 producer 的 `stageMatrix` 插一行 `step("sneaky-rebuild",["bash","packages/quay/scripts/build-dist.sh"])` | **1** | `UNMET: … the producer spawns build scripts outside its build stage: step("sneaky-rebuild", …)` |
| 负控③「build 之后被重建」 | 夹具把 `noNestedBuild.unchangedAfterBuild` 改 false | **1** | `UNMET: … noNestedBuild.unchangedAfterBuild=false (the carrier does not read true)` |
| 负控④「消费的不是那次 build 的产物」 | 夹具在 prebuilt 末尾追加一行 | **1** | `UNMET: … the prebuilt this root holds (034b4a09042f) is not the artifact the recorded build produced (2dabb18b4bb1)` |
| 负控⑤「陈旧运行」 | 夹具把 `generatedAt` 改成 2026-12-20 | **1** | `UNMET: … the build evidence (2026-12-20T00:00:00.000Z) predates the newest commit touching the acceptance carriers (2026-12-25T12:26:54+08:00) — a stale-run reading` |
| 不可读①「产物不存在」 | 夹具删 prebuilt | **3** | `NOT-EVALUATED: the artifact this clause is about does not exist in this root: plugin/vendor/quay/dist/quay.js` |
| 不可读②「真判据 worktree」 | `/home/yale/work/quay-worktrees/goal-GOAL-927` | **3** | 同上（该根今日确实没有 `plugin/vendor/quay/dist/quay.js`） |
| 不可读③「真主检出」 | `/data/home/yale/work/quay` | **3** | `NOT-EVALUATED: carrier absent from the root it is judged in: scripts/analysis/goal927-shipped-flow.mjs` |
| 误报对照 | 正控夹具里 meter 头部原文有 `⛔ This meter never runs a build, never nests one` | **0** | 注释被剥离 ⇒ 不因「出现 build 这个词」判红（按位置，不按关键词） |

实测耗时：真根/夹具均 **0.04-0.05s**（`/usr/bin/time`，三次）。⇒ `timeoutMs: 15000` 满足 AC-1059 的「≤声明期限的 60%」且余量极大。

**R7｜这条判据能真正进在域集合（这是它与 AC-1056 的关键差别）。** 同一条内联 criterion 交 `judgeCriterionCapability`：

```
/data/home/yale/work/quay                    => {"capability":"read-only","code":null,"reasons":[]}
/home/yale/work/quay-worktrees/goal-GOAL-927 => {"capability":"read-only","code":null,"reasons":[]}
```

⇒ 它在**激活根（主检出）上可认证**，因此能像 AC-1059/AC-1062/AC-1064 那样真的离开 `draft`、进入判官读的在域集合，而不是第五条张不开眼的影子 AC。

### 二、逐字：当前未被覆盖的是哪一句

GOAL-927 `## 退出条件` 的**第四句**，逐字（取自权威记录 `goals/GOAL-927-…md`）：

> 真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build。

### 三、为什么现有 AC 集合不覆盖它

1. **在域三条一次都不谈 build。** AC-1059（record timeoutMs 按实测成本标定）、AC-1062（计量器以 exit 3 表达「无法评估」）、AC-1064（timeoutMs 读数键在真实 child-process 调用集上）的 `criterion`/`expect` 全部只谈计量器的**计时与退出码卫生**；`build`/`prebuilt`/`nested` 三个词在 AC-1059 与 AC-1064 的记录里一次不出现，在 AC-1062 里只作为**后果**出现（「so a missing prebuilt dist can never be recorded as a branch-model violation」——说的是退出码含义，不是「build 必须是单独步骤、消费方不得重建」）。
2. **文本上唯一的认领者 AC-1056 不能被算作覆盖**：它是 `draft`（在域外），它在激活根不可认证（R2），而且它自己的 `criterion` 里**没有一条**测这一句的读数（R3）。
3. **活着的读数不在 AC 判据层**：`noNestedBuild` 三个字段由一条**测试**对**冻结载体**断言，且该测试文件不在主检出上（R4）。按退出条件自己的话「完整矩阵和结果绑定被测源码/产物身份及**本轮场景/运行**，缺失、陈旧、未执行、篡改证据不得通过」，一条 producer-era 的冻结读数恰恰是「陈旧」那一类，不能充当本轮的测量。
4. **因此今日的真实状态是一个无人读的违规面**：主检出的预构建产物与记录里那次 build 的产物 sha 不同、且落后 117 个提交（R5）。没有任何在域 AC、也没有任何 draft AC 的 `criterion` 会因这个事实变红。

### 四、为什么提议的判据覆盖它（逐词映射）

| 第四句里的词 | AC-1068 判据的具名取值 |
|---|---|
| 「真实 build」 | 只认 `scripts/analysis/goal927-shipped-flow.mjs` 的 `stageBuild` 函数体内的 build-script 调用点（`build-dist.sh/.mjs`、`package.sh`、`sync-vendor.sh`），并把该 stage 产出的产物按 sha256 与 `docs/evidence/goal927/shipped-entry.json` 的 `identity.build.core.sha256` 对账 |
| 「只作为单独产物步骤」 | 剥离注释后，producer 里所有 build-script 字面量必须**全部落在 `stageBuild` 内**；落在外面的调用行逐条点名（负控②红） |
| 「测试消费预构建产物」 | meter 与 test 两个消费载体剥离注释后**不得有任何 build-script 调用行**（负控①红）；且本根上那份 prebuilt 的 sha256 必须等于记录里那次 build 的产物 sha256（负控④红） |
| 「不嵌套 build」 | 冻结载体 `noNestedBuild.{rebuiltByBuildStage,unchangedAfterBuild,mtimeUnchangedAfterBuild}` 三者必须为 true（负控③红），且 `generatedAt` 必须晚于最后一次触及三个载体的实现提交（负控⑤红 = 陈旧运行） |
| 「缺失、陈旧、未执行、篡改证据不得通过」 | 载体/产物/证据任一不存在 ⇒ **exit 3**（`NOT-EVALUATED`，R6 的三条不可读臂）；读不懂 JSON / git 不可读 ⇒ exit 3；⛔ 永不以 exit 0 表示「没读到」 |
| 「不得以子任务 done 或分支已合并替代」 | 判据**一个字节都不读**任务状态、分支合并、`statusLog`；它只读载体文件、sha256、git 提交时刻 ⇒ done/merge 无法让它变绿 |

### 五、⛔ 与在飞提案的分工（不重复立案）

在飞（均 `needs-human`，本轮逐字读状态）：`gap-goal927-exit-condition1-ac-closure-provenance-uncovered`（第一句，提议 closure AC）、`gap-goal927-exit-condition2-matrix-round-binding-uncovered`（第二句，提议 `--bind` 判据）、`gap-goal927-exit-condition3-final-independent-audit-uncovered`（第三句，提议 AC-1065 终局审计）、`gap-goal927-acs-activation-refused-on-main-root`（提议 AC-1066：具名 AC 的在域性 + 两棵树载体对照）。**四条都不提这一句**，且其中三条**逐字把它让给了 AC-1056 的 `expect`**：

- `gap-goal927-exit-condition1-…:143`：「第四句（真实 build 作为单独产物步骤、测试消费预构建产物、不嵌套 build）⇒ AC-1056 的 `expect` 承接」
- `gap-goal927-exit-condition2-…:75`：「第四句… ⇒ AC-1056 承接（…）」
- `gap-goal927-exit-condition3-…:156`：「第四句（build 作为单独产物步骤、测试消费预构建产物、不嵌套 build）与「缺失/陈旧/未执行/篡改不得通过」⇒ AC-1056 的 `expect` 逐字承接，本提案不重复」

<!-- dedup-ref -->
**与 `gap-goal927-acs-activation-refused-on-main-root`（AC-1066）的关系（不是重复立案）**：它的机制 = 「退出条件点名的每条 AC 是否已离开 draft + 同一载体在两棵树上的对照」；本任务的机制 = **第四句这一句自己的内容判据**（build 的独立产物步骤 + 消费方不重建 + 产物身份对账）。它证明「五条进不去在域」，本条证明「即使五条进去了，这一句在 `criterion` 层也没人测」。`task-granularity-advice.ts --root /data/home/yale/work/quay --touches … --json` ⇒ `peers: []` / `mentions: []`。

### 六、逐字待写记录（人裁定采纳后，由人经 goal store 写入；⛔ 本任务不写）

```yaml
id: AC-1068
title: GOAL-927 的「真实 build 只作为单独产物步骤、测试消费预构建产物、不嵌套 build」必须由一条活在真实载体上的三态判据承接——独立步骤、消费方零 build 调用、产物身份对账且不陈旧
status: draft
kind: criterion
goal: GOAL-927
criterion: >-
  const cp=require("child_process"),fs=require("fs"),path=require("path"),crypto=require("crypto"); function die(code,msg){console.error(msg);process.exit(code)} const ACCEPT=process.cwd(); function git(args){const r=cp.spawnSync("git",args,{cwd:ACCEPT,encoding:"utf8",maxBuffer:67108864});return r.status===0?String(r.stdout).trim():null} const WTS=git(["worktree","list","--porcelain"]); if(WTS===null) die(3,"NOT-EVALUATED: git worktree list is unreadable in "+ACCEPT); const MAIN=(WTS.match(/^worktree (.+)$/m)||[])[1]; if(!MAIN) die(3,"NOT-EVALUATED: no worktree entry to locate the authoritative store"); let gfile=null; try{for(const f of fs.readdirSync(path.join(MAIN,"goals"))) if(/^GOAL-927-.*\.md$/.test(f)) gfile=path.join(MAIN,"goals",f)}catch(e){} if(!gfile) die(3,"NOT-EVALUATED: the authoritative GOAL-927 record is unreadable under "+path.join(MAIN,"goals")); const gbody=fs.readFileSync(gfile,"utf8"); const clause=gbody.split("## 退出条件").slice(1).join("\n"); if(!/不嵌套 build/.test(clause)) die(3,"NOT-EVALUATED: the GOAL-927 exit conditions carry no build-separation clause any more"); const CARRIERS={producer:"scripts/analysis/goal927-shipped-flow.mjs",meter:"scripts/analysis/goal927-branch-model-acceptance.mjs",test:"plugin/test/goal927-shipped-branch-model.test.mjs",prebuilt:"plugin/vendor/quay/dist/quay.js",evidence:"docs/evidence/goal927/shipped-entry.json"}; for(const k of ["producer","meter","test"]) if(!fs.existsSync(path.join(ACCEPT,CARRIERS[k]))) die(3,"NOT-EVALUATED: carrier absent from the root it is judged in: "+CARRIERS[k]); const Q2=String.fromCharCode(34),Q1=String.fromCharCode(39),BQ=String.fromCharCode(96); function strip(src){let out="",i=0,inq=null,esc=false; while(i<src.length){const c=src[i],n=src[i+1]; if(inq){out+=c; if(esc)esc=false; else if(c==="\\")esc=true; else if(c===inq)inq=null; i++; continue} if(c===Q2||c===Q1||c===BQ){inq=c;out+=c;i++;continue} if(c==="/"&&n==="/"){while(i<src.length&&src[i]!=="\n")i++;continue} if(c==="/"&&n==="*"){i+=2;while(i<src.length&&!(src[i]==="*"&&src[i+1]==="/"))i++;i+=2;continue} out+=c;i++} return out} const BUILD=/(?:build-dist\.(?:sh|mjs)|package\.sh|sync-vendor\.sh)/; const problems=[]; function bodyOf(src,fn){const a=src.indexOf("function "+fn+"(");if(a<0)return null;const b=src.indexOf("\nfunction ",a+1);return src.slice(a,b<0?src.length:b)} const pro=strip(fs.readFileSync(path.join(ACCEPT,CARRIERS.producer),"utf8")); const proBody=bodyOf(pro,"stageBuild"); if(proBody===null)problems.push("the producer has no stageBuild function, so no separate artifact-producing step exists"); const proLines=pro.split("\n").filter(l=>BUILD.test(l)); const proOutside=proBody===null?proLines:proLines.filter(l=>!proBody.includes(l)); if(proOutside.length>0)problems.push("the producer spawns build scripts outside its build stage: "+proOutside.map(l=>l.trim()).join(" | ")); for(const k of ["meter","test"]){ const src=strip(fs.readFileSync(path.join(ACCEPT,CARRIERS[k]),"utf8")); const hits=src.split("\n").filter(l=>BUILD.test(l)); if(hits.length>0)problems.push(CARRIERS[k]+" spawns a build ("+hits.length+" call line(s)): "+hits.map(l=>l.trim()).join(" | "))} const pre=path.join(ACCEPT,CARRIERS.prebuilt), evi=path.join(ACCEPT,CARRIERS.evidence); for(const [k,p] of [["prebuilt",pre],["evidence",evi]]){ if(!fs.existsSync(p)) die(3,"NOT-EVALUATED: the artifact this clause is about does not exist in this root: "+CARRIERS[k]+" ("+p+")")} const sha=(p)=>crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); const preSha=sha(pre); let eviRaw; try{eviRaw=JSON.parse(fs.readFileSync(evi,"utf8"))}catch(e){die(3,"NOT-EVALUATED: the shipped-entry carrier is unreadable or not JSON: "+String(e.message))} const nn=eviRaw.noNestedBuild||{}; for(const f of ["rebuiltByBuildStage","unchangedAfterBuild","mtimeUnchangedAfterBuild"]) if(nn[f]!==true)problems.push("noNestedBuild."+f+"="+JSON.stringify(nn[f])+" (the carrier does not read true)"); const buildSha=eviRaw&&eviRaw.identity&&eviRaw.identity.build&&eviRaw.identity.build.core&&eviRaw.identity.build.core.sha256; if(!buildSha) die(3,"NOT-EVALUATED: the carrier records no build identity (identity.build.core.sha256)"); if(buildSha!==preSha)problems.push("the prebuilt this root holds ("+preSha.slice(0,12)+") is not the artifact the recorded build produced ("+String(buildSha).slice(0,12)+")"); const paths=["scripts/analysis/goal927-shipped-flow.mjs","scripts/analysis/goal927-branch-model-acceptance.mjs","plugin/test/goal927-shipped-branch-model.test.mjs"]; const impl=git(["log","-1","--format=%cI","--"].concat(paths)); if(impl===null) die(3,"NOT-EVALUATED: git log is unreadable for the implementation paths"); const gen=Date.parse(String(eviRaw.generatedAt||"")); if(!Number.isFinite(gen)) die(3,"NOT-EVALUATED: the carrier has no readable generatedAt"); const implMs=Date.parse(impl); if(!Number.isFinite(implMs)) die(3,"NOT-EVALUATED: the newest implementation commit time is unreadable"); if(gen<implMs)problems.push("the build evidence ("+new Date(gen).toISOString()+") predates the newest commit touching the acceptance carriers ("+impl+") — a stale-run reading"); if(problems.length){console.error("UNMET: "+problems.length+" build-separation requirement(s) violated: "+problems.join(" ; "));process.exit(1)} console.log(JSON.stringify({acceptRoot:ACCEPT,mainRoot:MAIN,separateBuildStep:{producerSites:proLines.length,outsideStageBuild:0},consumersSpawnNoBuild:["meter","test"],prebuilt:{path:CARRIERS.prebuilt,sha256:preSha.slice(0,12)},noNestedBuild:nn,evidenceGeneratedAt:new Date(gen).toISOString(),newestImplementationCommit:impl}))
expect: Exit 0 only when, in the root the arms run in, every build-script call site lives inside the producer's own build stage, neither the meter nor the shipped test carries a build call site (judged by call position after comment stripping, never by the word "build"), the prebuilt bundle on hand is byte-identical to the artifact the recorded build produced, the carrier reads noNestedBuild {rebuiltByBuildStage, unchangedAfterBuild, mtimeUnchangedAfterBuild} all true, and the build evidence was generated after the newest commit touching those carriers. Exit 1 names each violated requirement (a consumer that builds, a build outside the separate step, a rebuild after the build, a prebuilt that is not that build, a stale run). Exit 3 = not-evaluated whenever the carriers, the prebuilt, the evidence or git are unreadable — a missing build artifact can never be recorded as a branch-model violation and never as a pass.
origin: >-
  GOAL-927 退出条件第四句「真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build」在在域 AC 集合（AC-1059/AC-1062/AC-1064，全部只谈计量器的计时与退出码卫生）里无任何判据承接；唯一在文本上认领它的 AC-1056 是 draft（在域外）、在激活根被判 criterion-capability-unevaluable、且它自己的 --arm shipped 判据不含任何 build 分离读数。仅有的 noNestedBuild 读数来自 producer-era 冻结载体，由一条不在主检出上的测试断言（:151 自标 "a producer-era reading"）。实读今日状态：主检出 plugin/vendor/quay/dist/quay.js sha 85b13524… 与载体记录 identity.build.core.sha256 b5f99b98401e… 不同，且落后 goal 分支 117 个提交 —— 退出条件禁止的陈旧/不匹配，无人读。
timeoutMs: 15000
```

判据（单行折叠，无单引号；`sh -c "node -e '<上列 criterion 原文>'"` 即逐字可跑）逐条覆盖 §四 表里的每一格；三态 = `0` 合格 / `1` 具名违规 / `3` 无法评估。

### 七、边界与可证伪预测

- ⛔ 本任务**只**写这一条任务记录；不建 AC 记录、不建判据脚本文件（判据是记录里的内联 `node -e`，不新增 `plugin/scripts/*.ts` ⇒ 不触发 capability-catalog / outline / laydown 三道注册闸）、不改任何既有 AC 的 criterion/expect、不撤 AC-1056。
- ⛔ 不把「让 GOAL-927 达成」当交付物：退出条件第五句「Goal 分支是否合回 develop 与发布由用户后续决定」仍是人的决定；本任务只补第四句的**可判定性**。
- **可证伪预测**：若人采纳并激活 AC-1068，它在判据求值根上今天应是 **exit 3**（该根没有 `plugin/vendor/quay/dist/quay.js`），在主检出上也是 **exit 3**（producer/meter 载体不在主检出）；一旦有人在 goal 分支根上真实跑一次独立的 build→install→matrix→chain→acceptance 流程（产物 + 载体重写），它应转 **exit 0**；任何人在测试或量具里嵌一次 build，它应立刻 **exit 1** 并点名那一行。若这三条里有任何一条**取不到**，说明本判据写错了，应把人裁定退回而不是硬推。

## AC

- [ ] AC1｜**决策句唯一且可整行匹配。** `awk '/^## Proposal$/{f=1;next} f&&NF{print;exit}' tasks/<本任务>.md` 的输出以 `**决策句（option (a)）**` 开头且含 `AC-1068`；该整行在本任务体中 `grep -cxF` = 1。任一不符 ⇒ 把差异写进任务体并保持未勾。
- [ ] AC2｜**§二 的引用与权威记录逐字一致、且只出现一次。** `grep -cF "真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build。" goals/GOAL-927-*.md` ≥ 1，且同一串在 `tasks/<本任务>.md` 中 `grep -cxF` = 1（句末标点含在串内）。贴三条命令与输出。
- [ ] AC3｜**§六 的记录可被 goal store 接收：九行键齐备、criterion 无单引号、三态齐备、期限为正整数且不是计时陷阱。** `awk '/^```yaml$/{f=1;next}/^```$/{f=0}f' tasks/<本任务>.md` 的输出须逐行命中九条正则且无多余行：`^id: AC-1068$` / `^title: ` / `^status: draft$` / `^kind: criterion$` / `^goal: GOAL-927$` / `^criterion: >-$` / `^expect: ` / `^origin: >-$` / `^timeoutMs: [1-9][0-9]*$`；该输出 `grep -c "'"` = 0；criterion 文本里 `die(3,` ≥1（not-evaluated 臂）、`process.exit(1)` ≥1（具名违规臂）、`NOT-EVALUATED` ≥1 与 `UNMET` ≥1（两个状态的措辞在判据自身字节里）；`timeoutMs` 取 §六 的值并满足 §一 R6 实测 0.05s ≤ 0.6×timeoutMs。贴九条命中与各计数；任一不符 ⇒ 保持未勾。
- [ ] AC4｜**判据可红可绿且存的字节与实测同形。** 用 AC3 抽出的 `criterion` 原文经 `sh -c` 在真 git 夹具上跑：正控（三载体 + build 产出的 prebuilt + `generatedAt` = 实现提交 + 60s）⇒ **exit 0** 且 stdout 含 `"outsideStageBuild":0` 与 `"consumersSpawnNoBuild"`；§一 R6 的负控①-⑤ 各 ⇒ **exit 1** 且 stderr 各自含 `spawns a build` / `outside its build stage` / `noNestedBuild.unchangedAfterBuild=false` / `is not the artifact the recorded build produced` / `predates the newest commit`；删 prebuilt ⇒ **exit 3**；真判据 worktree 与真主检出各 ⇒ **exit 3**（贴 exit 码与首行）。任一不符 ⇒ 记差异、保持未勾。
- [ ] AC5｜**⛔ 本任务没有动状态面。** `git status --porcelain goals/` 为空；`git log -1 --oneline -- goals/` 仍为 `19903ec60 goals: AC-285 field:supersedes by cli:2576073`；五条具名 AC 记录 sha256 与立案时逐条相等（AC-1052 `55a2e80d…` / AC-1053 `e9744a81…` / AC-1054 `0fed54c9…` / AC-1055 `7d545454…` / AC-1056 `7d199a86…`），GOAL-927 记录 `6dbfbb3c…`。任一不等 ⇒ exit 1 并写进任务体。
- [ ] AC6｜**人的裁定已逐字记回本任务体**（采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一），并引用 §一 R6 与 §三 的编号；该行只能由人写入（待外部）。

## DoD

**真实落地 = 人作出了可留痕的裁定，且（若采纳）AC-1068 真的以 `draft` 进了权威 store（`goal_get AC-1068` 可读回，`criterion` 与 §六 逐字相同），并在同一次裁定里写清「由哪条载体任务在 goal 分支根上真实跑一次独立 build→install→matrix→chain→acceptance 以把本条判据从 exit 3 推向 exit 0」** —— ⛔ 不是「任务体里写了一段待批的建议文本」就算完。

1. **裁定对象可核**：人对 §六 的 AC 文本作了 采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一，裁定文字逐字记回本任务体（引用 §一 R6 与 §三）。
2. **拟被裁定的文本可用**：AC2 / AC3 / AC4 的读数为真 —— 不接受「看起来像判据」的散文，也不接受只在夹具里绿、在真载体上给不出具名红或具名 exit 3 的文本。
3. **若采纳**：`goal_get AC-1068` 可读回且 `status: draft`；同一裁定写清 ①是否与 AC-1052..AC-1056 一并激活，②承载「真实 build 跑一次」的后续任务编号（该任务是产物生产，**不得**在本 AC 里内嵌 build —— 那正是本条要禁的嵌套 build）。
4. **⛔ 不越权**：全程未写 goal store、未翻任何 GOAL/AC 状态、未撤 AC-1056、未创建判据脚本文件、未派发工作；AC5 的复算与 `goals/` 空 diff 是这条的证据。
5. **若裁定「接受 draft 期间 `insufficient` 为预期读数」**：任务目的转为记录该裁定；同一 `sufficiencyCacheKey` 再次触发 follow-up 时应引用本任务，而不是重新论证。

## Dark axis (ADR-007)

- L_T：这正是本条要补的暗面 —— 今天没有任何量能区分「这个 bundle 是那次独立 build 产出的」与「它 9 天前就在那儿、比实现落后 117 个提交」，也没有量能区分「测试/量具消费预构建产物」与「某条路径顺手重建了一次」（后者在当前实现里只由一条 producer-era 冻结载体 + 一条不在主检出上的测试间接表示）。
- L_D / L_G：仍暗。本任务只新增一条任务记录与一段提案文本，不新增/移动生产模块或依赖边；判据是内联 `node -e`（读文件 + sha256 + 只读 git），**不新增** `plugin/scripts/*.ts`。

## Touches

- tasks/gap-goal927-exit-condition4-build-separation-uncovered.md
- goals/AC-1068-goal927-build-separation-criterion.md (new)（人裁定采纳后新建；⛔ 本任务不创建）

无代码面：本提案不改 `plugin/`、`packages/` 或 `scripts/`；判据自带的十臂控制由 §一 R6 的夹具配方承载（真 git 夹具 + 六条变异），AC 记录的判据是内联 `node -e`（单行折叠、无单引号）。
