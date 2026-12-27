---
id: gap-goal927-init-half-coverage-uncovered
title: GOAL-927 充分性 insufficient（在域 11 条；退出条件点名的 AC-1053 仍 draft ⇒ 初始化半边无在域判据）：提
  option (a) 新增 AC-1072 —— 在判据根自足实跑 --arm init 并独立对账每场景 Git 事实与载体字节身份的 init 半边
  closure 判据；⛔ 不写 goal store、⛔ 不翻任何状态
status: superseded
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
  superseded_reason: 原 gap 已闭合：AC-1053 已 achieved（activatedAt
    2026-12-26T07:16:45Z）且已在 GOAL-927 在域集合；GOAL-927 充分性已 covered；提案要写的 AC-1072
    id 已被另一条不同的 achieved criterion 占用（"GOAL-927 的 achieved 判定不得被自己的判据推翻"）；因此 "新增
    AC-1072 覆盖 init 半边" 不可执行。若仍需 shim 根负控制这一质量硬化，另立新任务并用空闲 AC id（AC-1078 起）。
goal_ac: AC-1053
---
**type:** proposal

## Proposal

**决策句（option (a)）**：为 GOAL-927 新增一条 `status: draft` 的 AC（建议 id `AC-1072`——`goals/` 现存最大为 `AC-1071`，且 `AC-1072` 在 `goals/` 与 `tasks/` 里都零命中 ⇒ 硬规则 8 不复用），把退出条件首句里**唯一没有在域判据承接的那一项（`AC-1053` = 标题的「初始化完成」半边）**落成一条**在判据求值根上自足可执行、三态（0/1/3）、并把每个场景的 Git 事实与载体字节身份自己重读一遍**的 init 半边 closure 判据。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改 AC-1052..AC-1070 的 criterion/expect、⛔ 不降任何证据门槛。

### 一、逐字：未被覆盖的是哪一句

`goal_get GOAL-927` 的 `## 退出条件` 首句，逐字：

> AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成；不得以子任务 done 或分支已合并替代。

标题里与它同指的那半句，逐字：

> 初始化完成与持续执行均保证落地基线、主检出写面分离

**未被覆盖的是首句里的 `AC-1053` 这一项**（= 标题的「初始化完成」半边；`## 范围` 的 B 段逐字写「B（AC-1053）：fresh/rebuild/合法配置重跑/branch-model-only 的最终后置保证…」）。首句要求五条具名 AC **各自**由真实执行的 criterion 达成；而充分性判官只读在域集合（`plugin/scripts/goal-driver.ts::inScopeAcsOf` = `status ∈ {active, achieved, needs-human}`，draft 不在域）。今天 `AC-1053` 是 `draft` ⇒ 判官看不见它 ⇒ 首句的第三项在**在域面上没有任何承接**。

### 二、为什么现有在域集合覆盖不了它（2026-12-26 本轮重取的读数）

**R1｜判官看到的正是这 11 条，`AC-1053` 不在其中。** 命令与输出逐字：

```
$ node -e '<读 goals/*.md：goal==GOAL-927 逐条打印 id/status；in-scope = status ∈ {active,achieved,needs-human}>'
AC-1052 achieved IN
AC-1053 draft out
AC-1054 achieved IN
AC-1055 achieved IN
AC-1056 achieved IN
AC-1057 superseded out
AC-1059 achieved IN
AC-1062 achieved IN
AC-1064 achieved IN
AC-1065 active IN
AC-1066 active IN
AC-1068 active IN
AC-1069 active IN
AC-1070 draft out
inScope=11 total=14
```

在域 11 条里，谈「初始化」的只有 `AC-1056`（shipped 臂），而它**测的是构建并安装后的 shipped 入口**，不是 init 场景逐条的 `develop` 解析 / 主检出分支 / before-after refs；`AC-1066`/`AC-1069` 是**记录与闭包**判据（下面 R2 逐字给出：它们今天正红在这件事上，而不是在替它）。⇒ 首句点名的 `AC-1053` 项，在在域面上既无同名承接、也无同义承接。

**R2｜判官的裁决与本 Goal 自己的在域判据给出同一读数。** 轮记录逐字 `.quay/goal-round.jsonl`：`{"sufficiency": {"goal": "GOAL-927", "verdict": "insufficient"}}`（goals 的 key `5a6a7dbcf3f705ee7405e0c1a2e5e00d4eb95f2ebb5ddc7c13fe83816ceee5cb`，首见 `2026-12-26T09:18:45.413Z`）。而 `AC-1066`（在域、active）自己的判据在今天 `2026-12-26T10:00:59.118Z` 的读数逐字（`.quay/gate-events.jsonl`，id `3959de64-…`）：

```
UNMET: 1 of 5 AC(s) named in GOAL-927 exit conditions are still draft, so the sufficiency judge
cannot see them (in-scope = active/achieved/needs-human); the reading shows draft=[AC-1053]
```

**R3｜`AC-1053` 离不开 draft 的原因是可归因的、且不是「载体没写」。** `tasks/gap-goal927-activation-gate-criterion-root.md` 读数 13/72/130 逐字：第 7 次尝试 `goal write AC-1053 …` 先打印 `goal-store: activated AC-1053 — criterion ran in 2288ms (pass)`，随即

```
goal-store: write failed: cannot activate AC-1053: criterion vacuous (fidelity judge: vacuous) — pass --force to override
exit=2
```

其余四条（AC-1052/1054/1055/1056）已离开 draft。该任务同时判定：`AC-1053` 的拒绝**不能归因于它修的那条 cwd/求值根缺陷**（同一条记录里 AC-1055 在同一修法下 `faithful` 并激活成功），落在**写入时保真性闸那个 LLM 判定**上，并建议单独立条。⛔ 本提案不替你 `--force`、不改 `criterion`/`expect`。

**R4｜物质面今天已经交付（所以本提案不是「补一个还没实现的判据」）。** 在判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 原文实跑：

```
$ node --no-warnings --experimental-strip-types scripts/analysis/goal927-branch-model-acceptance.mjs --arm init
init: PASS (4/4 pass, 0 fail, 0 not-evaluated, 2351 ms)          # 进程墙 2.383s，exit 0
$ … --arm shipped
shipped: PASS (3/3 pass, 0 fail, 0 not-evaluated, 792 ms)        # exit 0
```

⇒ 缺的不是执行，缺的是**一条能进入在域集合、且能在写入时过闸**的判据记录。

### 三、为什么本提案覆盖得到（差别是可测量的，不是措辞）

候选判据**自己**实跑 `--arm init`（新跑，⛔ 不读任何既有/陈旧报告），并**自己**把载体报告的每一项与盘上字节对账：4 个冻结场景全 `pass`、每场景带 `refsBefore`/`refsAfter` 与 post-run `modelState`、authorized 场景的 `refs/heads/develop` 是 40-hex commit 且 post-run 模型 `satisfied`、unauthorized 场景非零退出 + 模型非 satisfied + `refsAfter` 为空（脚手架保留、无首提交）、`build.files` 三个 init 载体的 `sha256` 等于**判据当场重算**的字节、`source.identity` 的 `workingBytesMatchCommit`/`implementationAncestorOfHead` 均为 true（运行绑定到已提交实现）。

**这不是「把 AC-1053 抄一遍」，两者差别有一条命令可查的取假判据**（本轮实测，三态并排）：

```
真实判据根                                          ⇒ exit 0   PASS: …branch-model.ts 88a3e8cd088f @ b2157278
shim 根（meter 退出 0、报告声称 pass，但零 Git 事实） ⇒ exit 1   UNMET: … 13 violation(s)（逐条具名）
缺载体根（无 scripts/analysis/goal927-…mjs）         ⇒ exit 3   NOT-EVALUATED: … cannot be judged here
```

第一行 vs 第二行是**关键**：`AC-1053` 的 criterion 就是 `--arm init` 本身 ⇒ 在 shim 根上它会 **exit 0（绿）**；候选判据在同一根上 **exit 1 并逐条点名 13 项缺失**。即「报告自称 pass 而载体上没有 Git 事实」这一类，`AC-1053` 结构上分不出，候选判据分得出 —— 这正对退出条件第二句「缺失、陈旧、未执行、篡改证据不得通过」在 init 半边上的落点。

**为什么它更可能过写入时的闸**：候选判据是自足的 `node -e`（它自己 spawn 产品、自己读文件、自己打印结论），与今天**已成功激活**的 `AC-1065`/`AC-1066`/`AC-1068`/`AC-1069` 同形（`statusLog: actor=goal-driver, reason=triage: activate`）；`AC-1053` 被拒的是「判据把执行委托给一个脚本」这一形态。⚠️ 但这是**概率不是保证**：若闸仍对候选判据给 `vacuous`，那说明缺陷在闸本身（R3 已建议单独立条），本提案如实写明这一点，⛔ 不用 `--force` 绕过。

**成本与 `timeoutMs` 校准（AC-1059 口径）**：实测臂墙 `2351–2383 ms` ⇒ 声明 `timeoutMs: 60000` 时实测占 60% 上限的 **4.0%**，一只在自己界内被杀的臂不可能被记成裁决。

### 四、候选 AC 记录（供人裁定后逐字写入；⛔ 本任务不写 goal store）

```
id: AC-1072
title: init 半边的覆盖由一次真实 --arm init 运行与其载体 Git 事实对账达成，缺载体/缺事实不得伪装满足
status: draft
kind: criterion
goal: GOAL-927
timeoutMs: 60000
criterion: node -e '
（逐字见下，完整原文；⛔ 只允许 node -e 包裹，裸 JS 会被 gate 的 sh 判成 Syntax error ⇒ exit 2）
'
expect: Exit 0 only when, in the criterion root, a LIVE --arm init run (never a pre-existing or
  sealed report) passes all four frozen scenarios and the criterion ITSELF re-reads the carrier:
  result.state=pass with counts {total:4,pass:4,fail:0,notEvaluated:0}; a 64-hex matrixSha256; report.arm=init;
  source.identity with 64-hex implementationSha256, 40-hex implementationCommit, workingBytesMatchCommit=true
  and implementationAncestorOfHead=true (the measured bytes ARE the committed implementation, and it is
  under HEAD); build.files recording exactly packages/quay/bin/quay.ts, packages/quay/src/init.ts and
  packages/quay/src/core/branch-model.ts with sha256 equal to the bytes this criterion hashes NOW; every
  scenario carrying refsBefore + refsAfter + a post-run modelState; the authorized-first-commit scenario
  showing refs/heads/develop at a 40-hex commit, post-run modelState=satisfied and a reason other than
  primary-on-develop/on-baseline; the unauthorized-first-commit scenario exiting non-zero with
  modelState≠satisfied and refsAfter empty (scaffolding preserved, no first commit). Exit 1 names EACH
  violated requirement. Exit 3 = not-evaluated whenever the arm carrier, the arm's report, or the arm's
  own exit-3 state makes the postcondition unjudgeable — so a missing carrier can never be recorded as
  a violated requirement NOR as a pass. READ-ONLY apart from one temp dir outside the repository; the
  criterion spawns only the meter and spawns no build.
```

criterion 原文（本轮已按 gate 的同形 `sh -c` 在判据根、shim 根、缺载体根三处实测，逐字如下；⛔ 它不含单引号以免破坏 `node -e '…'` 包裹）：

```
node -e '
const fs=require("fs"),path=require("path"),cp=require("child_process"),crypto=require("crypto"),os=require("os");
const NL=String.fromCharCode(10);
function die(code,msg){process.stderr.write(msg+NL);process.exit(code);}
const root=process.cwd();
const script=path.join(root,"scripts/analysis/goal927-branch-model-acceptance.mjs");
if(!fs.existsSync(script))die(3,"NOT-EVALUATED: init arm carrier scripts/analysis/goal927-branch-model-acceptance.mjs does not resolve in the criterion root ("+root+") -- the init postcondition cannot be judged here");
const H40=/^[0-9a-f]{40}$/,H64=/^[0-9a-f]{64}$/;
const WANT=["init-authorized-first-commit","init-unauthorized-first-commit","init-valid-config-rerun","init-branch-model-only"];
const CARRIERS=["packages/quay/bin/quay.ts","packages/quay/src/init.ts","packages/quay/src/core/branch-model.ts"];
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"ac927-init-"));
const reportPath=path.join(tmp,"init.json");
const run=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types",script,"--arm","init","--report",reportPath],{cwd:root,encoding:"utf8",timeout:600000,maxBuffer:67108864});
if(run.error)die(3,"NOT-EVALUATED: could not run the init arm: "+String(run.error.message||run.error));
if(run.status===3)die(3,"NOT-EVALUATED: the init arm reported not-evaluated (exit 3)"+NL+String(run.stdout||"").slice(-1500)+String(run.stderr||"").slice(-1500));
let report=null;
try{report=JSON.parse(fs.readFileSync(reportPath,"utf8"));}catch(e){die(3,"NOT-EVALUATED: the init arm report is absent or unreadable at "+reportPath+" ("+String(e.message||e)+")");}
if(run.status!==0)die(1,"UNMET: the init arm exits "+run.status+" -- the init postcondition is not delivered by the product"+NL+JSON.stringify(((report.result||{}).counterexamples)||[]).slice(0,2000));
const bad=[];
const res=report.result||{};
if(res.state!=="pass")bad.push("result.state="+String(res.state));
const counts=res.counts||{};
if(counts.total!==4||counts.pass!==4||counts.fail!==0||counts.notEvaluated!==0)bad.push("result.counts="+JSON.stringify(counts));
if(!H64.test(String(report.matrixSha256||"")))bad.push("matrixSha256 is not a 64-hex sealed matrix identity: "+String(report.matrixSha256));
if(report.arm!=="init")bad.push("report.arm="+String(report.arm));
const ident=(report.source||{}).identity||{};
if(!H64.test(String(ident.implementationSha256||"")))bad.push("source.identity.implementationSha256 is not 64-hex");
if(!H40.test(String(ident.implementationCommit||"")))bad.push("source.identity.implementationCommit is not a 40-hex commit: "+String(ident.implementationCommit));
if(ident.workingBytesMatchCommit!==true)bad.push("source.identity.workingBytesMatchCommit="+String(ident.workingBytesMatchCommit)+" -- the measured implementation bytes are not the committed ones");
if(ident.implementationAncestorOfHead!==true)bad.push("source.identity.implementationAncestorOfHead="+String(ident.implementationAncestorOfHead)+" -- the run is not bound to an implementation committed under HEAD");
const files=(report.build||{}).files||[];
if(files.length!==CARRIERS.length)bad.push("build.files="+files.length+" (expected "+CARRIERS.length+" init carriers)");
for(const rel of CARRIERS){
  const rec=files.find(function(f){return f.module===rel;});
  const abs=path.join(root,rel);
  if(!rec){bad.push("build.files does not record "+rel);continue;}
  if(!fs.existsSync(abs)){bad.push("init carrier absent from the criterion root: "+rel);continue;}
  const live=crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
  if(live!==String(rec.sha256))bad.push("identity drift on "+rel+": report="+String(rec.sha256).slice(0,12)+" live="+live.slice(0,12));
}
const entries=report.entries||[];
if(entries.length!==WANT.length)bad.push("entries="+entries.length+" (expected "+WANT.length+" frozen init scenarios)");
for(const sid of WANT){
  const e=entries.find(function(x){return x.id===sid;});
  if(!e){bad.push("missing init scenario "+sid);continue;}
  if(e.verdict!=="pass")bad.push(sid+" verdict="+String(e.verdict)+" -- "+String(e.detail||"").slice(0,300));
  const p=e.predicate||{};
  if(!p.modelState)bad.push(sid+" carries no independently recorded post-run model state");
  if(!Array.isArray(e.refsAfter))bad.push(sid+" carries no post-run ref list (the Git facts are not on the carrier)");
  if(!Array.isArray(e.refsBefore))bad.push(sid+" carries no pre-run ref list (no before/after Git evidence)");
}
const auth=entries.find(function(x){return x.id==="init-authorized-first-commit";});
if(auth){
  const dev=(auth.refsAfter||[]).filter(function(l){return /^refs\/heads\/develop /.test(l);})[0]||"";
  const devSha=dev.split(" ")[1]||"";
  if(!H40.test(devSha))bad.push("authorized run: refs/heads/develop does not resolve to a commit ("+(dev||"absent")+")");
  const pm=(auth.predicate||{}).modelState;
  if(pm!=="satisfied")bad.push("authorized run post-run model="+String(pm)+" (expected satisfied)");
  const pr=String((auth.predicate||{}).reason||"");
  if(pr==="on-baseline"||pr==="primary-on-develop")bad.push("authorized run: the primary checkout sits on develop (reason="+pr+")");
}
const unauth=entries.find(function(x){return x.id==="init-unauthorized-first-commit";});
if(unauth){
  const exit=(unauth.run||{}).exit;
  if(exit===0)bad.push("unauthorized run exited 0 -- an incomplete init was reported as success");
  const pm=(unauth.predicate||{}).modelState;
  if(pm==="satisfied")bad.push("unauthorized run post-run model=satisfied -- no-commit incompleteness was reported as a complete model");
  const heads=(unauth.refsAfter||[]).length;
  if(heads>0)bad.push("unauthorized run lost or rewrote refs ("+heads+" ref(s)) instead of preserving scaffolding");
}
try{fs.rmSync(tmp,{recursive:true,force:true});}catch(e){}
if(bad.length)die(1,"UNMET: the init half is not covered by a real init run tied to this implementation -- "+bad.length+" violation(s):"+NL+bad.join(NL));
process.stdout.write("PASS: the init half is delivered by a live --arm init run in the criterion root: 4/4 frozen scenarios pass, each carries before/after Git ref facts and a post-run model state, refs/heads/develop resolves to a commit on the authorized run with the primary checkout off develop, the unauthorized run stays incomplete and creates no commit, and the measured carrier bytes equal the committed implementation (branch-model.ts "+String(ident.implementationSha256).slice(0,12)+" @ "+String(ident.implementationCommit).slice(0,8)+")"+NL);
'
```

### 五、采纳路径（人裁定；⛔ 本任务不执行任何一条）

- **(a1) 采纳并改挂（推荐）**：写 `AC-1072`（draft），`supersede` `AC-1053` → `AC-1072`，并把 `## 退出条件` 首句与 `## 范围` B 段的 `AC-1053` 项改写为 `AC-1072`（⛔ 本任务不替你写）。这样**具名集合 = 在域集合**，判官的 id 对齐不再被一条无法激活的记录卡住；而**没有任何要求被降低**——`AC-1072` 的判据本身就在跑同一个 `--arm init`，并且额外要求 R4 的 4/4 与第三节的对账（shim 实验证明它比 `AC-1053` 严格）。
- **(a2) 采纳但保留 `AC-1053`**：写 `AC-1072` 与 `AC-1053` 并存，另修保真性闸使 `AC-1053` 也能激活。此时首句的 id 项仍指向 draft 记录 ⇒ 判官的 `insufficient` 可能继续（如实写明：本提案**不声称**仅靠新增记录就能让它改判）。
- **(c) 否决**：不动 AC 集合；则该 Goal 的初始化半边继续只由一条无法离开 draft 的记录认领（`AC-1066`/`AC-1069` 会继续如实报红）。

### 六、本提案不声称的东西

- ⛔ 不声称「判官会改判 `covered`」——那是语义裁决，不由本任务声明；本任务只交付「在域面上存在一条真正执行 init 半边的判据」这个**可读事实**。
- ⛔ 不声称 `AC-1053` 该被 `--force` 激活，也不声称它「已达成」。
- ⛔ 不把写入时保真性闸的 `vacuous` 拒绝写成硬前置：它是**相关但独立**的机制缺陷（R3），本提案只如实记录该风险。

<!-- dedup-ref -->
去重读数（按机制，不按症状关键词）：`tasks/` 里 `GOAL-927` 相关 32 条，其中 `label: goal-sufficiency` 的四条（`gap-goal927-exit-condition1..4-*-uncovered`）全部 `superseded`（已采纳为 AC-1065/1068/1069/1070）；`tasks/gap-goal927-activation-gate-criterion-root.md`（`ready`）修的是**激活闸的求值根**，与本提案的「新增一条判据记录」不是同一机制；本轮 `grep -l 'GOAL-927' tasks/*.md` 中**没有**任何非 `superseded` 任务在提 AC / 退出条件变更。粒度读数：`task-granularity-advice.ts --touches goals/AC-1072-init-half-coverage-criterion.md --touches tasks/gap-goal927-init-half-coverage-uncovered.md` ⇒ `peers: []`（无合并候选）。

## AC

- [ ] AC1｜提案可复核（机械）：`node -e` 读 `tasks/gap-goal927-init-half-coverage-uncovered.md`，断言 body 同时含退出条件原句「AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成」、标题半句「初始化完成与持续执行均保证落地基线」、未覆盖项 `AC-1053` 的 `draft out` 读数、以及 `inScope=11 total=14` ⇒ exit 0；贴命令与退出码。
- [ ] AC2｜候选判据在判据根原文实跑为绿：把 `## 四` 的 criterion 原文以 `sh -c '<原文>'` 形式在判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 执行 ⇒ exit 0，stdout 首行以 `PASS:` 开头；贴 argv、退出码、首行与实测墙（本轮读数 2383 ms，声明 `timeoutMs: 60000` ⇒ 占 AC-1059 的 60% 上限的 4.0%）。
- [ ] AC3｜同一判据能取假且三态互不同形（⛔ 只贴正臂不算）：(a) shim 根（meter 退出 0、报告声称 pass、零 Git 事实、`build.files: []`）⇒ exit 1 且逐条具名 ≥3 项；(b) 缺载体根（无 `scripts/analysis/goal927-branch-model-acceptance.mjs`）⇒ exit 3 且首行 `NOT-EVALUATED:`。三条读数（0/1/3）与各自根路径并排贴出。
- [ ] AC4｜（待外部）`AC-1072` 记录按 `## 四` 的 id/criterion/expect/timeoutMs 写入 store（draft 即可），且其后 `inScopeAcsOf` 口径（`goal==GOAL-927 ∧ status ∈ {active, achieved, needs-human}`）里出现一条真正执行 init 半边的判据 —— 该写入只能由人 yale 裁定（待外部）

## DoD

真实落地 = ① `## 四` 的候选判据在判据根**原文实跑** exit 0（不是「写进任务体」即算）；② 同一判据在 shim 根 exit 1 并逐条具名、在缺载体根 exit 3（两臂都不是 0，且 1 与 3 不同形）；③ 提案被采纳为一条真实 AC 记录后，GOAL-927 的在域集合里出现一条真正执行 init 半边的判据。⛔ 不把「判官改判 covered」「`AC-1053` 离开 draft」「`--force` 激活了 `AC-1053`」写成本任务的验收；⛔ 不用写 goal store 换取绿（那是人的裁定，不是执行者的交付）；⛔ 不改 `AC-1052..AC-1070` 的 criterion/expect 来凑。

## Touches

- goals/AC-1072-init-half-coverage-criterion.md
- tasks/gap-goal927-init-half-coverage-uncovered.md

## Needs-Human

**阻碍原因：本任务的产物是裁定，不是代码** —— 在域 AC 集合是人的决定（goal store 写入、AC 状态翻转都不是执行者可以做的事）。请人在 `## 五、采纳路径` 里写下结论：

- **(a1)** 采纳并改挂（`AC-1072` 写入 + `supersede AC-1053`→`AC-1072` + 退出条件/范围里的 id 项改写）；
- **(a2)** 采纳但保留 `AC-1053`，另修写入时保真性闸（`criterion vacuous` 拒绝，R3 读数 13）；
- **(c)** 否决，则本任务归档。

裁定前请先看第三节的三态实测（0/1/3）与 R4 的双臂实跑读数 —— 它们回答的不是「判据写没写」，而是「这条判据今天在真实载体上给不给读数、能不能取假」。
