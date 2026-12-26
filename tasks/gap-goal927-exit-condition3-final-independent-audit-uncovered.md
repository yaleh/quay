---
id: gap-goal927-exit-condition3-final-independent-audit-uncovered
title: GOAL-927 充分性 insufficient（在域 AC = 四条 timeoutMs 计量
  AC）：退出条件第三句「最终由独立派发审计者重读 Git 事实与运行载体」只被 draft 的 AC-1056 的 expect 认领 ⇒ 提 option
  (a) 新增 AC-1065（终局审计判据：审计晚于实现、读真实主检出与真实隔离任务落地、Git 事实可复现）；⛔ 不写 goal store、⛔
  不翻任何状态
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
  superseded_reason: 已采纳：创建 AC-1065（draft，GOAL-927，final independent audit）。载体任务 =
    gap-goal927-branch-model-acceptance-carrier。
  superseded_by:
    - AC-1065
    - gap-goal927-branch-model-acceptance-carrier
---
**type:** proposal

## Proposal

**决策句（option (a)）**：为 GOAL-927 新增一条 `status: draft` 的 AC（建议编号 `AC-1065`——现存最大为 `AC-1064`，且 `AC-1061` 已被 GOAL-926 的 AC 占用 ⇒ 硬规则 8 不得复用），把它落成一条自足的机械判据：GOAL-927 退出条件点名的「最终由独立派发审计者重读 Git 事实与运行载体」这一句，必须由一个**晚于它所审计的实现提交、绑定当前实现提交、读的是本仓库真实主检出、读的是一条真实隔离任务的真实 fan-in 落地**的审计载体来兑现，而且判据**自己现在**重读这些 Git 事实并与载体逐项对账。⛔ 本任务**不写 goal store、不创建 AC 记录、不翻任何 GOAL/AC 状态、不修改 AC-1052..AC-1064 的 criterion/expect、不撤 AC-1056、不激活任何 AC**。人裁定采纳后，由人决定以 `draft`（与 AC-1052..AC-1056 同形）写入并由哪条载体任务实装载体字段。

### 一、本轮读数（2026-12-25 重取；cwd=`/data/home/yale/work/quay`，判据 worktree=`/data/home/yale/work/quay-worktrees/goal-GOAL-927`）

**R1｜在域集合仍只有计量 AC；退出条件点名的五条仍全 `draft`（在域外）。**

```
$ for f in goals/AC-105[2-9]-*.md goals/AC-106[0-4]-*.md; do printf "%-8s %-10s %s\n" "$(grep -m1 '^id:' $f|sed 's/^id: //')" "$(grep -m1 '^goal:' $f|sed 's/^goal: //')" "$(grep -m1 '^status:' $f|sed 's/^status: //')"; done
AC-1052  GOAL-927   draft
AC-1053  GOAL-927   draft
AC-1054  GOAL-927   draft
AC-1055  GOAL-927   draft
AC-1056  GOAL-927   draft
AC-1057  GOAL-927   achieved
AC-1058  GOAL-926   active
AC-1059  GOAL-927   achieved
AC-1060  GOAL-926   achieved
AC-1061  GOAL-926   draft
AC-1062  GOAL-927   active
AC-1063  GOAL-926   active
AC-1064  GOAL-927   active
$ # 在域口径 = active|achieved|needs-human（goal-driver.ts:620-626 inScopeAcsOf）
IN-SCOPE AC-1057 achieved | AC-1059 achieved | AC-1062 active | AC-1064 active
```

在域四条**全部**是 acceptance arm 的 `record timeoutMs` 计量 AC（声明 / 标定 / 退出码词汇 / 调用点集合），没有一条读 Git 事实、读审计载体、或提到主检出与隔离任务 ⇒ 判官给 `insufficient` 是**真阳性**。

**R2｜两条在飞提案各自承接了哪一句——第三句被「判给 AC-1056」而不是被承接。**

```
$ grep -n "第三句\|AC-1056 的 expect" tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md
$ # 原文（逐字）："- 第三句（独立派发审计者重读 Git 事实 + 至少一条真实隔离任务 worktree→验证→fan-in + 主检出 off-develop 且保留不冲突脏文件）⇒ AC-1056 的 `expect` 逐项承接；"
$ grep -m1 '^status:' tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md tasks/gap-goal927-exit-condition2-matrix-round-binding-uncovered.md
tasks/…exit-condition1…: needs-human   # 承接第一句，并把第三句判给 AC-1056
tasks/…exit-condition2…: needs-human   # 承接第二句
```

⇒ 第三句今天**没有任何提案**在补它，只有一次「判给 AC-1056」的**委托**。本任务是对那次委托的反证 + 替代提案，不是重复。

**R3｜那次委托为什么不能成立（四条，全部本机实读）。**

- **R3a｜AC-1056 是 `draft`，而在域谓词排除 draft。** `goal-driver.ts:620-626 inScopeAcsOf` 只收 `status ∈ {active, achieved, needs-human}`；判官的输入就是这四条的 id/title/expect（`goal-sufficiency-judge.ts` 的 `buildSufficiencyPrompt`）。⇒「由 AC-1056 的 expect 承接」在判官看来**等于没承接**：只要第三句仍只写在那条 draft 的 expect 里，`insufficient` 的输入哈希不变、判定不变。
- **R3b｜AC-1056 的臂从未产出过一次绿。** 台账全量计数（`gate:"goal"` 事件）：`AC-1056 pass 0 / fail 94 / not-evaluated 5`。把一个终局要求挂在这条至今零绿的臂上，等于把「审计已发生」交给一条尚未完成的交付链。
- **R3c｜唯一存在的审计载体读的是 `/tmp` 夹具链，不是本仓库真实主检出。** `docs/evidence/goal927/independent-audit.json`（goal 分支）逐字读数：

```
generatedAt: 2026-12-24T08:45:49.384Z
auditor.dispatchedBy: worker:gap-branch-model-acceptance-carrier | implementerRead: false
top-level keys: schema,auditor,generatedAt,worktree,head,commands,selfTest,invariantArm,
                baselineCheck,independentControls,provenance,discrepancies,conclusion,shippedEntry
shippedEntry.chainFacts.readings:
  primaryBranch: author, primarySha: 439bae8db29cd72880503346130d56806c799c59
  source: "recomputed with the auditor's own git/wc/sha256sum against /tmp/goal927-shipped-run/chain/repo …"
  worktreeListedAfterLanding: false
```

即：它判「主检出 off-develop + 脏文件保留」的那个「主检出」是 **`/tmp/goal927-shipped-run/chain/repo`**（夹具链的主检出 `439bae8d…`），**不是**本工作区真实主检出 `/data/home/yale/work/quay`（`author`，`HEAD 2956080f…`，104 条 `git --no-optional-locks status --porcelain`）。顶层键里**没有** `primaryCheckout` / `isolatedTask` / `auditedPaths` / `auditedTip` / `implementer`，`conclusion` 里**没有** `verdict`（只有 `controlsReproduced`/`notes`；`shippedEntry.conclusion.verdict` 是另一层）。⇒「真实主检出」与「真实隔离任务」这两个对象在载体上没有落点。
- **R3d｜它按时间就不可能覆盖「最终」：审计早于它要审计的实现。** 同一 goal 分支的提交时刻：

```
$ for p in packages/quay/src/core/branch-model.ts packages/quay/src/init.ts packages/quay/src/domain/execution-branch-policy.ts scripts/analysis/goal927-branch-model-acceptance.mjs; do printf "%-62s %s\n" "$p" "$(git log -1 --format='%h %cI' -- $p)"; done
packages/quay/src/core/branch-model.ts                    b21572783 2026-12-24T17:52:07+08:00
packages/quay/src/init.ts                                 46832d14f 2026-12-24T20:10:08+08:00
packages/quay/src/domain/execution-branch-policy.ts        b91e87186 2026-12-24T21:06:54+08:00
scripts/analysis/goal927-branch-model-acceptance.mjs      f2ef68f0c 2026-12-24T19:10:53+08:00
$ # 载体 generatedAt 2026-12-24T08:45:49.384Z = 16:45:49+08:00 ⇒ 早于上述四个提交
```

**形态**：退出条件要的是「**最终**……重读」，而今天**没有任何量**能区分「审计是当前实现之后做的」与「审计是几轮之前的旧快照」——守与不守同形（硬规则 9 / 3b）。这正是本条 AC 要造的仪器。

**R4｜判据的绿可达与九态可证伪（真跑，夹具 `/tmp/g927fx2`：真 `git init` 的主检出 + `git worktree add` 的联动 worktree）。**

```
--- GREEN control
{"auditedTip":"0104f75a…","auditedPaths":1,"primaryBranch":"author","dirtyPreserved":2,
 "isolatedTask":"gap-fixture-isolated","landing":"0104f75a…","commands":3,"verdict":"confirmed"}
EXIT=0
--- M1 真实主检出被切到 develop      → UNMET: primary-on-develop:develop | primary-branch-mismatch:author!=develop   EXIT=1
--- M2 一个被声明保留的脏文件消失    → UNMET: dirty-file-lost:untracked.txt                                   EXIT=1
--- M3 primaryCheckout.path 指向联动 worktree
                                    → UNMET: primary-not-main-worktree:/tmp/g927fx2/linked!=/tmp/g927fx2/live    EXIT=1
--- M4 isolatedTask 指向 /tmp 夹具链 → UNMET: fixture-isolated-task:/tmp/goal927-chain/repo                     EXIT=1
--- M5 landing commit 不在受审分支上 → UNMET: landing-not-on-audited-branch:786a2012…                            EXIT=1
--- M6 隔离任务的任务记录不存在      → UNMET: unpaired-isolated-task:gap-no-such-task                           EXIT=1
--- M7 审计早于实现提交              → UNMET: pre-implementation-audit:packages/quay/src/core/branch-model.ts:
                                             2000-01-01T00:00:00.000Z<2026-12-25T08:36:11+08:00                 EXIT=1
--- M8 实现提交在审计之后又变了      → UNMET: stale-audit-binding:packages/quay/…:33c0854f…!=0104f75a…             EXIT=1
--- M9 退出条件不再要求独立审计      → UNMET: exit-conditions-no-longer-demand-independent-audit                  EXIT=1
--- M10 载体整份缺失                 → NOT-EVALUATED: independent-audit carrier unreadable (…)                    EXIT=3
--- 复原                              → 与 GREEN 逐字相同                                                       EXIT=0
```

同一份判据按 AC 记录里**实际存下的字节**（YAML 折叠后的文本）在夹具上跑 = `EXIT=0`，在真判据 worktree 上跑 = `EXIT=1`。

**R5｜生产读数（今天）：exit 1，18 条具名缺失——既不是 exit 0（无空洞放绿），也不是一刀切 exit 3（没把读不懂伪装成无法评估）。**

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && sh /tmp/g927aud/ac1065-crit.sh
UNMET: 18 final-audit requirement(s) not met: missing-field:auditedTip | missing-field:auditedPaths |
 missing-field:implementer.tasks | missing-field:primaryCheckout.path | missing-field:primaryCheckout.branch |
 missing-field:primaryCheckout.dirtyFiles | missing-field:isolatedTask.id | missing-field:isolatedTask.worktreePath |
 missing-field:isolatedTask.landingCommit | missing-field:conclusion.verdict | missing-audited-paths |
 no-dirty-file-preserved | missing-implementer-tasks | unrelated-audited-tip:undefined |
 primary-not-main-worktree:undefined!=/data/home/yale/work/quay | primary-detached-or-unreadable:undefined |
 primary-status-unreadable:undefined | fixture-isolated-task:undefined
EXIT=1
```

其中 `primary-not-main-worktree:…!=/data/home/yale/work/quay` 就是判据**自己**从判据 worktree 里 `git worktree list --porcelain` 读到的**真实主检出**（跨 worktree 同一 common git dir ⇒ 这一读数不会被层间改写，硬规则 4c）。

**R6｜只读与成本**：判据只 spawn `git rev-parse|worktree list|log|cat-file|merge-base|symbolic-ref` 与 `git --no-optional-locks status --porcelain`（`--no-optional-locks` 即不刷新索引），不写任何 ref / 索引 / 记录 / 任务 / 审计字节；真判据 worktree 上实测 **0.03s** 墙钟（`time` 读数：0.02user 0.01system 0:00:03elapsed）；AC 记录声明 `timeoutMs: 30000`（AC-1059 的 60% 标定要求 ≥ 成本/0.6 ≈ 0.05s ⇒ 余量充分；AC-1057 要求的「自带期限」满足）。

**R7｜去重（按机制，不按症状）。**

```
$ grep -l "criterion:.*git" goals/AC-*.md
goals/AC-1043-…  # GOAL-926 的 active-goal enforceability 判据
goals/AC-182-…   # 别的 goal，develop doc ff-only
$ grep -l "primaryCheckout\|auditedPaths\|isolatedTask" goals/*.md | wc -l
0
$ node --experimental-strip-types plugin/scripts/task-granularity-advice.ts \
    --touches tasks/<本任务>.md --touches goals/AC-1065-goal927-final-independent-audit-criterion.md --json
⇒ peers: []  ·  mentions: []
```

仓库里没有任何 AC 的 criterion 对 GOAL-927 读 Git 事实 + 读审计载体 + 要求「审计晚于实现 / 读真实主检出 / 读真实隔离任务」。机制层：`goal-sufficiency-judge.ts` 只把在域 AC 的 `id/title/expect` 喂给语义判官；`goal-driver.ts` 的关闭路径（`goalFlipDecision` + `goalCloseBlockFromRecords`）没有一条读审计载体 —— ⇒ 「审计是否真的发生过」在关闭链上是**没有仪器**的纪律。

### 二、未被覆盖的是哪一句（逐字）

GOAL-927 `## 退出条件` **第三句**，逐字（整行，取自 `goals/GOAL-927-…md`）：

最终由独立派发审计者重读 Git 事实与运行载体，至少一条真实隔离任务完成 worktree→验证→fan-in，主检出保持 off-develop 且保留不冲突脏文件。

**为什么现有 AC 集合不覆盖它**：在域集合（R1）四条全是 record timeoutMs 计量，判官只看在域 AC 的 id/title/expect（R2/R3a）⇒ 这句话点名的三个对象——**独立派发的终局审计**、**真实主检出**、**真实隔离任务落地**——在判官可见面上一次都没出现。唯一「认领」它的是 `draft` 的 AC-1056 的 expect 散文（R2），而 R3a..R3d 逐条说明那次认领在**在域性**（draft 不入域）、**完成度**（臂 0 pass / 94 fail）、**对象真实性**（读的是 `/tmp` 夹具链的主检出）、**时序**（审计早于实现）四个方面都不成立，且**没有任何量能把陈旧审计与当前审计区分开**。

**已覆盖、⛔ 本提案不重复的部分**（写明是为了让人看清这里只补一个洞）：第一句 ⇒ 在飞 `gap-goal927-exit-condition1-…`（提议一条 closure AC：点名的 id 必须在域 + achieved + 带 `treeSha` 的 pass 事件晚于 `activatedAt`）；第二句 ⇒ 在飞 `gap-goal927-exit-condition2-…`（提议一条 `--bind` 判据）；第四句（build 作为单独产物步骤、测试消费预构建产物、不嵌套 build）与「缺失/陈旧/未执行/篡改不得通过」⇒ AC-1056 的 expect 逐字承接，本提案不重复；第五句（合回与发布由用户后定）⇒ 延后声明，不是判据。本提案**只补第三句**，并且**不判**任何臂的产品判决、不设第六臂、不重跑量具、不撤 AC-1056。

### 三、为什么提议的判据覆盖第三句（逐词对应）

| 退出条件里的词 | AC-1065 判据里的具名取值 |
|---|---|
| 最终 | `generatedAt` ≥ 各 `auditedPaths[*].commit` 的提交时刻（否则 `pre-implementation-audit:<path>:<generatedAt><<commitDate>`）；每条受审路径的 `commit` 必须等于判据**现在**从 HEAD 复算出的该路径末次提交（否则 `stale-audit-binding:<path>:<rec>!=<cur>`） |
| 由独立派发审计者 | `auditor.implementerRead === false`（否则 `auditor-read-implementer`）、`auditor.dispatchedBy` 不在 `implementer.tasks` 里（否则 `same-chain-audit:<who>`）；⛔ 独立性除这两条外是**载体自述**，判据不吞吐；`expect` 里明写「独立性的机械部分只到这一步」，不假装测了它（硬规则 4） |
| 重读 Git 事实 | 判据自己 spawn 的 git 读：`worktree list` → 真实主检出、`symbolic-ref --short HEAD` → 分支、`--no-optional-locks status --porcelain` → 脏文件集、`log -1 --format=%H -- <path>` → 实现提交、`merge-base --is-ancestor` → 血缘。全部与载体声明逐项对账 |
| 与运行载体 | 载体是**既有**的 `docs/evidence/goal927/independent-audit.json`（不新造并行文件）；`commands` ≥3 条且各带整数 `exit`（否则 `too-few-audit-commands` / `malformed-audit-command`），`discrepancies` 必须为空（否则 `audit-recorded-discrepancies`），`conclusion.verdict` 必须写出（否则 `missing-field:conclusion.verdict`） |
| 至少一条真实隔离任务完成 worktree→验证→fan-in | `isolatedTask.worktreePath` 必须在 `quay-worktrees/` 下（否则 `fixture-isolated-task`：`/tmp` 夹具链在此被具名拒绝）、`tasks/<id>.md` 必须存在（否则 `unpaired-isolated-task`）、`landingCommit` 必须存在且是 HEAD 的祖先（否则 `landing-commit-absent` / `landing-not-on-audited-branch`） |
| 主检出保持 off-develop | `primaryCheckout.path` 必须**逐字等于**判据从自己的 worktree 读到的 `git worktree list --porcelain` 的**第一条**（主 worktree）——夹具链的主检出在此被具名拒绝（`primary-not-main-worktree`）；否则 `primary-detached-or-unreadable` |
| 保留不冲突脏文件 | `primaryCheckout.dirtyFiles` 非空（否则 `no-dirty-file-preserved`），且每一条现在仍是 `git --no-optional-locks status --porcelain` 的一项（否则 `dirty-file-lost:<path>`） |
| 缺失 / 读不懂（独立第三态） | 只有输入整份读不到才是 `NOT-EVALUATED` + exit 3：goal store 缺 / GOAL-927 记录缺 / **审计载体整份缺失** / `git HEAD` 读不到。⛔ 不与 fail 同形，⛔ 不与 pass 同形 |
| （防自动变绿） | GOAL-927 的 `## 退出条件` 节若不再要求独立审计 ⇒ `exit-conditions-no-longer-demand-independent-audit`（exit 1），本 AC 不会在目标收回该要求后继续绿 |

### 四、提议的 AC 全文（人裁定采纳后按此写入 goal store；⛔ 本任务不创建）

```yaml
---
id: AC-1065
title: GOAL-927 的终局判定必须由一次晚于实现、独立派发、读真实主检出与真实隔离任务落地的审计给出，夹具链与陈旧审计不得通过
status: draft
kind: criterion
goal: GOAL-927
criterion: >-
  const fs=require("fs"),cp=require("child_process");
  const NL=String.fromCharCode(10);
  const C="docs/evidence/goal927/independent-audit.json";
  function git(args,cwd){try{return cp.execFileSync("git",args,{cwd:cwd||process.cwd(),encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:1<<28})}catch(e){return null}}
  let gfile=null;try{gfile=fs.readdirSync("goals").filter(f=>/^GOAL-927[-].*[.]md$/.test(f))[0]||null}catch(e){console.error("NOT-EVALUATED: goal store absent under "+process.cwd()+": "+e.message);process.exit(3)}
  if(!gfile){console.error("NOT-EVALUATED: GOAL-927 record absent under "+process.cwd());process.exit(3)}
  const gtext=fs.readFileSync("goals/"+gfile,"utf8"),GL=gtext.split(NL);
  let gs=-1;for(let i=0;i<GL.length;i++){if(/^##[ \t]*.*退出条件/.test(GL[i])){gs=i;break}}
  let exitText="";if(gs>=0){let ge=GL.length;for(let i=gs+1;i<GL.length;i++){if(/^## /.test(GL[i])){ge=i;break}}exitText=GL.slice(gs+1,ge).join(NL)}
  let A;try{A=JSON.parse(fs.readFileSync(C,"utf8"))}catch(e){console.error("NOT-EVALUATED: independent-audit carrier unreadable ("+C+"): "+e.code+": "+e.message);process.exit(3)}
  const head=git(["rev-parse","HEAD"]);if(head===null){console.error("NOT-EVALUATED: git HEAD unreadable under "+process.cwd());process.exit(3)}
  const headSha=head.trim();
  const wt=git(["worktree","list","--porcelain"]);if(wt===null){console.error("NOT-EVALUATED: git worktree list unreadable");process.exit(3)}
  const first=wt.split(NL).filter(l=>l.startsWith("worktree "))[0];if(!first){console.error("NOT-EVALUATED: git worktree list names no worktree");process.exit(3)}
  const mainWt=first.slice("worktree ".length).trim();
  const real=p=>{try{return fs.realpathSync(p)}catch(e){return p}};
  const au=A.auditor||{},im=A.implementer||{},pc=A.primaryCheckout||{},it=A.isolatedTask||{},cc=A.conclusion||{};
  const bad=[];
  if(gs<0)bad.push("missing-section:exit-conditions");else if(exitText.indexOf("独立派发审计者")<0)bad.push("exit-conditions-no-longer-demand-independent-audit");
  const need=[["generatedAt",A.generatedAt],["auditedTip",A.auditedTip],["auditedPaths",A.auditedPaths],["auditor.mode",au.mode],["auditor.dispatchedBy",au.dispatchedBy],["auditor.implementerRead",au.implementerRead],["implementer.tasks",im.tasks],["primaryCheckout.path",pc.path],["primaryCheckout.branch",pc.branch],["primaryCheckout.dirtyFiles",pc.dirtyFiles],["isolatedTask.id",it.id],["isolatedTask.worktreePath",it.worktreePath],["isolatedTask.landingCommit",it.landingCommit],["commands",A.commands],["discrepancies",A.discrepancies],["conclusion.verdict",cc.verdict]];
  for(const kv of need){const v=kv[1];if(v===undefined||v===null||v==="")bad.push("missing-field:"+kv[0])}
  if(!Array.isArray(A.auditedPaths)||!A.auditedPaths.length)bad.push("missing-audited-paths");
  if(!Array.isArray(pc.dirtyFiles)||!pc.dirtyFiles.length)bad.push("no-dirty-file-preserved");
  if(!Array.isArray(im.tasks))bad.push("missing-implementer-tasks");
  if(!Array.isArray(A.commands)||A.commands.length<3)bad.push("too-few-audit-commands:"+(Array.isArray(A.commands)?A.commands.length:0));
  else for(let i=0;i<A.commands.length;i++){const c=A.commands[i]||{};if(typeof c.cmd!=="string"||!c.cmd.length||typeof c.exit!=="number")bad.push("malformed-audit-command:"+i)}
  if(Array.isArray(A.discrepancies)&&A.discrepancies.length>0)bad.push("audit-recorded-discrepancies:"+A.discrepancies.length);
  if(au.implementerRead!==false)bad.push("auditor-read-implementer:"+String(au.implementerRead));
  if(Array.isArray(im.tasks)&&im.tasks.indexOf(au.dispatchedBy)>=0)bad.push("same-chain-audit:"+au.dispatchedBy);
  const gd=Date.parse(A.generatedAt);
  if(!(gd===gd))bad.push("unparseable-generatedAt:"+A.generatedAt);
  if(git(["merge-base","--is-ancestor",String(A.auditedTip),headSha])===null)bad.push("unrelated-audited-tip:"+A.auditedTip);
  for(const p of (Array.isArray(A.auditedPaths)?A.auditedPaths:[])){
    const path=(p&&p.path)||"",rec=(p&&p.commit)||"";
    if(!path||!rec){bad.push("malformed-audited-path:"+JSON.stringify(p));continue}
    const cur=git(["log","-1","--format=%H","--",path]);
    if(cur===null||cur.trim()!==rec){bad.push("stale-audit-binding:"+path+":"+rec+"!="+String(cur===null?"unreadable":cur.trim()));continue}
    const cd=git(["log","-1","--format=%cI","--",path]);
    const cm=cd===null?NaN:Date.parse(cd.trim());
    if(gd===gd&&cm===cm&&gd<cm)bad.push("pre-implementation-audit:"+path+":"+A.generatedAt+"<"+cd.trim());
  }
  if(real(String(pc.path||""))!==real(mainWt))bad.push("primary-not-main-worktree:"+pc.path+"!="+mainWt);
  const liveBr=pc.path?git(["--no-optional-locks","-C",pc.path,"symbolic-ref","--short","HEAD"]):null;
  if(liveBr===null)bad.push("primary-detached-or-unreadable:"+pc.path);
  else{
    const lb=liveBr.trim();
    if(lb==="develop"||pc.branch==="develop")bad.push("primary-on-develop:"+lb);
    if(lb!==pc.branch)bad.push("primary-branch-mismatch:"+pc.branch+"!="+lb);
  }
  const st=pc.path?git(["--no-optional-locks","-c","core.quotePath=false","-C",pc.path,"status","--porcelain"]):null;
  if(st===null)bad.push("primary-status-unreadable:"+pc.path);
  else{
    const live=new Set();
    for(const l of st.split(NL)){if(!l.length)continue;let q=l.slice(3);if(q.indexOf(" -> ")>=0)q=q.slice(q.indexOf(" -> ")+4);live.add(q)}
    for(const f of (Array.isArray(pc.dirtyFiles)?pc.dirtyFiles:[])){if(!live.has(f))bad.push("dirty-file-lost:"+f)}
  }
  if(!/quay-worktrees[\\/]/.test(String(it.worktreePath||"")))bad.push("fixture-isolated-task:"+it.worktreePath);
  if(it.id&&!fs.existsSync("tasks/"+it.id+".md"))bad.push("unpaired-isolated-task:"+it.id);
  if(it.landingCommit){
    if(git(["cat-file","-e",String(it.landingCommit)+"^{commit}"])===null)bad.push("landing-commit-absent:"+it.landingCommit);
    else if(git(["merge-base","--is-ancestor",String(it.landingCommit),headSha])===null)bad.push("landing-not-on-audited-branch:"+it.landingCommit);
  }
  if(bad.length){console.error("UNMET: "+bad.length+" final-audit requirement(s) not met: "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({auditedTip:String(A.auditedTip),auditedPaths:A.auditedPaths.length,primaryBranch:pc.branch,dirtyPreserved:pc.dirtyFiles.length,isolatedTask:it.id,landing:it.landingCommit,commands:A.commands.length,verdict:cc.verdict}));
expect: |-
  Exit 0 only when `docs/evidence/goal927/independent-audit.json` itself states, and this
  criterion's own live re-read confirms: (a) every `auditedPaths[*]` commit equals the commit
  this criterion recomputes for that path from HEAD, so a source change after the audit is
  `stale-audit-binding` and never silently accepted, and the audit's `generatedAt` is not
  earlier than those commits' committer dates (`pre-implementation-audit`); (b) `auditedTip`
  is an ancestor of the audited tree's HEAD (`unrelated-audited-tip`); (c)
  `primaryCheckout.path` is exactly the MAIN worktree that `git worktree list --porcelain`
  reports from this criterion's own worktree — the real primary checkout, so a `/tmp`
  fixture chain's primary is rejected as `primary-not-main-worktree`; its live
  `symbolic-ref --short HEAD` equals the recorded branch and is not `develop`
  (`primary-on-develop`, `primary-branch-mismatch`); every recorded `dirtyFiles` entry is
  still an entry of the live `git --no-optional-locks status --porcelain`
  (`dirty-file-lost`) and the recorded list is non-empty (`no-dirty-file-preserved`); (d)
  `isolatedTask.worktreePath` is under `quay-worktrees/` (`fixture-isolated-task`), its
  `tasks/<id>.md` exists (`unpaired-isolated-task`), and its `landingCommit` exists and is
  an ancestor of HEAD (`landing-commit-absent`, `landing-not-on-audited-branch`); (e)
  `auditor.implementerRead` is false (`auditor-read-implementer`), `auditor.dispatchedBy`
  is not one of `implementer.tasks` (`same-chain-audit`), at least three executed commands
  with integer exits are recorded (`too-few-audit-commands`, `malformed-audit-command`), no
  discrepancies are recorded (`audit-recorded-discrepancies`), and `conclusion.verdict` is
  stated (`missing-field:conclusion.verdict`); (f) GOAL-927's own `## 退出条件` still
  demands this audit (`exit-conditions-no-longer-demand-independent-audit`), so the AC
  cannot stay green after the goal stops asking for it. A carrier that exists but omits any
  of these is a decided FAIL (exit 1) naming the missing field — never a pass. NOT-EVALUATED
  is its own state (exit 3) only when an input cannot be read at all: no goal store / no
  GOAL-927 record / no audit carrier / no `git HEAD`. READ-ONLY: only
  `git rev-parse|worktree|log|cat-file|merge-base|symbolic-ref` and
  `git --no-optional-locks status` are spawned; no ref, index, record, task or audit byte is
  written. Independence beyond `implementerRead:false` plus a `dispatchedBy` outside
  `implementer.tasks` is DECLARED by the carrier and is not itself measured here; what IS
  measured is currency (audited commit == current commit), object identity (the real main
  worktree, a real task worktree, a real landing commit) and reproducibility of every Git
  fact the carrier asserts.
origin: |-
  GOAL-927 退出条件第三句（本任务 §二 逐字引用）在本轮的在域集合里没有任何承接：在域的是
  AC-1057(achieved) / AC-1059(achieved) / AC-1062(active) / AC-1064(active)，四条都是
  acceptance arm 的 record timeoutMs 计量 AC，不读 Git 事实、不读审计载体、不提主检出或隔离任务。
  ⛔ 与两条在飞提案不重复：gap-goal927-exit-condition1-...（needs-human）承接第一句并**明确把
  第三句判给 AC-1056 的 expect**；gap-goal927-exit-condition2-...（needs-human）承接第二句。
  本任务是对那次「判给 AC-1056」的**反证**（§一 R3）：AC-1056 是 draft（在域谓词 goal-driver.ts
  inScopeAcsOf 只收 active/achieved/needs-human ⇒ 它的 expect 永远进不了判官的输入），且它的
  arm 至今 0 pass / 94 fail；仓库里唯一存在的审计载体 docs/evidence/goal927/independent-audit.json
  generatedAt=2026-12-24T08:45:49.384Z，早于它所应审计的实现提交（branch-model.ts 17:52+08:00、
  init.ts 20:10+08:00、execution-branch-policy.ts 21:06+08:00），它的 chainFacts 主检出是
  /tmp/goal927-shipped-run/chain/repo 这条夹具链（primarySha 439bae8d…），而不是本工作区主检出
  /data/home/yale/work/quay（author，HEAD 2956080f…）；顶层键里没有 primaryCheckout / isolatedTask /
  auditedPaths / auditedTip / implementer / conclusion.verdict ⇒ 「最终」「真实主检出」「真实隔离任务」
  「陈旧不得通过」四项在载体上都没有落点。2026-12-25 由 goal-sufficiency follow-up 立案提出；
  ⛔ 本提案不创建 AC 记录、不激活、不撤 AC-1056；编号 AC-1065（现存最大 AC-1064；AC-1061 已被
  GOAL-926 占用 ⇒ 硬规则 8）。
timeoutMs: 30000
---
```

⛔ 它不判五臂的产品判决、不改 AC-1052..AC-1064 的判据、不做 draft→active 的激活（激活归人）、不撤 AC-1056；它只让「终局审计是否真的发生、且是对**这一份**实现与**这一个**真实主检出」变成一条可跑、可红、可绿、可与「未评估」区分的判据。

### 五、采纳/驳回各自的可执行后果（供人裁定）

- **采纳（draft）**：把 §四 的 AC 记录写入 store，`status: draft`（与 AC-1052..AC-1056 同形），并另立一条载体任务去产 `primaryCheckout` / `isolatedTask` / `auditedPaths` / `auditedTip` / `implementer.tasks` / `conclusion.verdict` 六个字段（写的是**既有**载体文件，不是新文件）。采纳本身**不会**让 `insufficient` 变 `covered`——本 AC 进域需要人激活，这一点必须明说，不能靠「写了就绿」。
- **驳回并给替代**：人应指明第三句改由哪条**在域**的 AC 承接（draft 的 AC-1056 不构成承接，见 R3a）；或按 option (b) 修订退出条件，把第三句的「最终」降级为「交付链内部审计」（那会削弱 GOAL-927 的终局可核性，应显式写出代价）。
- **接受「draft 期间 `insufficient` 是预期读数」**：本任务目的转为记录该裁定；此后同一输入再触发同一 follow-up 时应引用本任务，而不是重新论证。

### 六、冻结读数（供裁定后复算，证明本任务没有动状态面）

```
$ sha256sum goals/GOAL-927-*.md goals/AC-105[2-9]-*.md goals/AC-106[0-4]-*.md
6dbfbb3c0fc467ed60735020ac33ba9f8bfac5b229a9dc931246b696976804ee  goals/GOAL-927-…
55a2e80d0e02f53ae47c51b4d98b1c9ec40d6c93c497b9ad7fed61db451d8f01  goals/AC-1052-…
e9744a81efe1d015b3cd4aa8b34e020903a6c1746427b5ac7556b8d0e0fb0154  goals/AC-1053-…
0fed54c90d529798a6a0c762e4944fd7260d8ec27987d6b626f67f87a8a36027  goals/AC-1054-…
7d545454aff6cad1c43515c582a659aa2114994bbb3efc0f5f1200ce99857a89  goals/AC-1055-…
7d199a86717cd3ece3d7c1bb07e518922ebe586b604bcc48624300c55952fffe  goals/AC-1056-…
8a48d4910c4a81d7c90fdc481a7e3100c73fc6eaf326c96b9a2c355568c8e53f  goals/AC-1057-…
b17dab218fbc5a882ea60be596f830a7f05bcfffe6046707f521fbcf24ddd4d7  goals/AC-1059-…
579e213262d279eb500be0543c999114ed6b7ff5fecde00229e076a4820c6fd7  goals/AC-1062-…
c56b8667ce589b322c2fcf807edc1baf2a71a26946204c1c2abc6cae711c8717  goals/AC-1064-…
$ git log --oneline -1 -- goals/   → d06d4c922 goals: AC-1064 field:origin by cli:1037298
$ git status --porcelain goals/ | wc -l   → 0
```

## AC

- [ ] AC1｜**决策句唯一且可整行匹配。** `awk '/^## Proposal$/{f=1;next} f&&NF{print;exit}' tasks/<本任务>.md` 的输出以 `**决策句（option (a)）**` 开头且含 `AC-1065`；该行整行在任务体中出现恰好一次（`grep -cxF "<该行>"` = 1）。任一不符 ⇒ exit 1。（贴命令与输出。）
- [ ] AC2｜**§二 逐字引用必须与 GOAL-927 记录逐字一致、且只出现一次。** 断言 `grep -cF "<第三句整行>" goals/GOAL-927-*.md` ≥ 1 且 `grep -cxF "<第三句整行>" tasks/<本任务>.md` = 1；同一句在本卷出现两处即为漂移。（贴三条命令与输出。）
- [ ] AC3｜**§四 的 AC 文本可被 goal store 接收，判据单行折叠后无单引号、自带期限。** 跑一条 `node -e`（下面给出，逐字可复现）：从任务体抽唯一 yaml 代码块，要求八键齐备（`id`=AC-1065 / `title` / `status`=draft / `kind`=criterion / `goal`=GOAL-927 / `criterion` / `expect` / `origin`）、`criterion` 不含单引号、含九个具名 code（`stale-audit-binding`、`pre-implementation-audit`、`primary-not-main-worktree`、`primary-on-develop`、`dirty-file-lost`、`fixture-isolated-task`、`unpaired-isolated-task`、`landing-not-on-audited-branch`、`exit-conditions-no-longer-demand-independent-audit`）、`timeoutMs` 为正整数；打印 `AC3 PASS` 且 exit 0。
- [ ] AC4｜**判据可红可绿，且存的字节与实测同形。** 用 AC3 解析出的 `criterion` 原文经 `sh -c` 在 §一 R4 的夹具上跑 ⇒ `EXIT=0` 且 stdout 含 `"isolatedTask":"gap-fixture-isolated"`；在真判据 worktree 上跑 ⇒ `EXIT=1` 且 stderr 含 `primary-not-main-worktree:…!=/data/home/yale/work/quay` 与 `missing-field:auditedTip`；M1..M9 九个负控各命中 §一 R4 里点名的 code，M10 ⇒ `EXIT=3`。任一不符 ⇒ 把差异写进任务体并**保持未勾**。（这条同时是「绿可达 ⇒ 红不是结构的」证据。）
- [ ] AC5｜**⛔ 本任务没有动状态面（对 §六 冻结读数复算）。** 重取十条 `goals/` sha256 与 §六 逐条相等；`git log --oneline -1 -- goals/` 与 §六 相同；`git status --porcelain goals/` 为空。任一不等 ⇒ exit 1 并把差异写进任务体。（贴复算输出。）
- [ ] AC6｜**人的裁定已逐字记回本任务体**（采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一），并引用 §一 R1 与 §三 的编号体系；该行只能由人写入（待外部）。

## DoD

**真实落地 = 人作出了可留痕的裁定，且（若采纳）AC-1065 真的以 `draft` 进了权威 store（`goal_get AC-1065` 可读回），并在同一次裁定里写清它与 AC-1052..AC-1056 的激活关系、以及由哪条载体任务去产 §四 要求的六个载体字段** —— ⛔ 不是「任务体里写了一段待批的建议文本」就算完。

1. **裁定对象可核**：人对 §四 的 AC 文本作了 采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一，裁定文字逐字记回本任务体（引用 §一 R1 与 §三）。
2. **拟被裁定的文本可用**：AC2 / AC3 / AC4 的读数为真 —— 不接受「看起来像判据」的散文，也不接受只在夹具里绿、在真判据 worktree 上无法给出具名红的文本。
3. **若采纳**：`goal_get AC-1065` 可读回且 `status: draft`；同一裁定写清 ①是否与 AC-1052..AC-1056 一并激活，②承载六个载体字段的后续任务编号。
4. **⛔ 不越权**：全程未写 goal store、未翻任何 GOAL/AC 状态、未撤 AC-1056、未创建载体、未派发工作；AC5 的复算与 `goals/` 空 diff 是这条的证据。
5. **若裁定「接受 draft 期间 `insufficient` 为预期读数」**：任务目的转为记录该裁定；同一 `sufficiencyCacheKey` 再次触发 follow-up 时应引用本任务，而不是重新论证。

## Dark axis (ADR-007)

- L_G / L_D：仍暗。本任务只新增一条任务记录与一段提案文本，不新增/移动生产模块或依赖边。若采纳，AC-1065 的判据是 `node -e` 内联读（goal store + `docs/evidence/goal927/independent-audit.json` + 只读 git），**不新增** `plugin/scripts/*.ts` ⇒ 不触发 capability-catalog / outline / laydown 三道注册闸。
- L_T：这正是本条要补的暗面 —— 今天没有任何量能区分「终局审计是当前实现之后做的」与「几轮之前的旧快照」，也没有量能区分「审计读的是本仓库真实主检出」与「读的是 `/tmp` 夹具链」。

## Touches

- tasks/gap-goal927-exit-condition3-final-independent-audit-uncovered.md
- goals/AC-1065-goal927-final-independent-audit-criterion.md (new)（人裁定采纳后新建；本任务 ⛔ 不创建）
无代码面：本提案不改 `plugin/`、`packages/` 或 `scripts/`；判据自带的十态控制由 §一 R4 的夹具脚本承载，AC 记录的判据是内联 `node -e`。
