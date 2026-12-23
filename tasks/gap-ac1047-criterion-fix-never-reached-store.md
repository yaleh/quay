---
id: gap-ac1047-criterion-fix-never-reached-store
title: AC-1047 的判据修正只落在 goal/GOAL-926，gate 读取的 canonical store 从未收到 ⇒ 经 provider
  ABI 把三条根判据落进 store 并证明 pass 可归因且仍可取假
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
goal_ac: AC-1047
---
**type:** proposal

## Proposal

**结论**：AC-1047 今天仍 exit 1（6/6），但修复不是没做——修复提交 `1325044b1`（三条根判据 + 三值探针）**只存在于 `refs/heads/goal/GOAL-926`**，而 `quay goal gate` 读的是 canonical store（主检出 author / develop 的 `goals/*.md`），所以生产每轮执行的仍是修复前的单根判据。本任务交付物 = 把这条**已合并到 goal 分支、但从未到达 gate 读取面**的修正**逐字**落进 store，并证明 AC-1047 判据 exit 0、打印可归因的 judged set、且仍可被取假。

**实测读数（本轮 2026-12-24 本地 = 2026-12-23T17:00Z 起，cwd=/data/home/yale/work/quay）**：
- `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1047 --json` ⇒ `verdict: "fail"`（2026-12-23T17:00:30Z），reason 逐字仍为修复前文案：`UNMET: 6 of 6 artifact-naming draft AC(s) name a file absent from /data/home/yale/work/quay with no todo/ready task carrying goal_ac: AC-1033 ... AC-1041`。
- `git branch -a --contains 1325044b1` ⇒ **只有 `goal/GOAL-926`**。`grep -c 'WHERE a named artifact'`：author 工作树=0、`git show develop:`=0、`git show goal/GOAL-926:`=**1**。
- 反证（不是判据自己的缺陷）：同一 store 根换成 goal 判据 worktree（它带着修正记录）⇒ `goal gate AC-1047 --json --root /home/yale/work/quay-worktrees/goal-GOAL-926` = `verdict: "pass"`（2026-12-23T17:05:59Z，`treeSha fe1b0cb8`）。⇒ 差别只在"记录在哪条分支"，不在判据逻辑。
- 把修正判据文本从 goal 分支逐字抽出、按 gate 的两种 cwd（canonical checkout 与 goal 判据 worktree）各实跑一次 ⇒ 均 **exit 0**，stdout 是 6 条 judged 的 JSON，`artifactRoots` 指向 `/data/home/yale/work/quay-worktrees/goal-GOAL-926` 或 `refs/heads/goal/GOAL-926:<path>`。
- 六条产物：`git cat-file -e goal/GOAL-926:<path>` **6/6 成立**；canonical checkout `[ -e <path> ]` **6/6 为假**。依赖面：goal/GOAL-926 相对 author HEAD 的 `plugin/scripts/claim-task.ts` = +250/-4、`plugin/scripts/worker-driver.ts` = +566/-4（未合并代码）。

<!-- dedup-ref -->
**为什么早先两个修复没有保持**：①`gap-goal926-orphan-draft-ac-owners`（done）为六条 draft AC 各立了 todo 载体，六条后来全部跑成 `done`（`gap-goal926-ac1033-claim-readiness-audit` / `-ac1037-lease-renewal-liveness` / `-ac1038-claim-settlement-recovery` / `-ac1039-shadow-decision-observation` / `-ac1040-multicheckout-validation-harness` / `-ac1041-multicheckout-evidence-report`），产物留在 goal 分支 ⇒ 判据的 `carried` 臂全部落空。②`gap-meta-criterion-artifact-root`（done）改对了判据，但它的任务工作树从 goal/GOAL-926 分叉（GOAL-926 交付类任务的惯例），fan-in 把 `goals/` 修改合并回 goal 分支而不是 store ⇒ gate 读不到该修改。两条都不是"判据写错第二次"，而是**修正的落点不是读取面**。

<!-- dedup-ref -->
**与 parked 人裁的关系（⛔ 本任务不自选）**：`tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md`（needs-human / PARKED）问的是「store 与 goal/&lt;id&gt; 谁在位」。**本任务的动作在两种候选裁定下都成立**——选 (a) 读分支文本时 AC-1047 本就 pass，落地只是把同文本写进 store；选 (b) 以 store 为准时，落地正是 (b) 要求的『修正先落地再被计量』。故本任务不预占该裁定，也⛔不读任何未落地的 AC 文本（落地的就是已合并到 goal 分支的同一条文本）。

**为什么不是"把产物搬进 canonical checkout"**：六条产物用到 goal 分支上 `claim-task.ts`/`worker-driver.ts` 的未合并代码；单独搬产物会得到"存在但红"的空壳，正是判据要排除的形态。⛔ 禁止在六个路径造任何占位/空壳文件。

<!-- dedup-ref -->
**去重与合并候选（本 skill 步骤 2/2b）**：`goal_ac: AC-1047` 的既有任务只有 `gap-goal926-orphan-draft-ac-owners` 与 `gap-meta-criterion-artifact-root`，均 `done`（上一轮修复未保持的证据，按 skill 2a 不构成重复）；唯一 in-flight 的 `gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo`（needs-human）只问裁定、不做本动作。`task-granularity-advice.ts --root /data/home/yale/work/quay --touches goals/AC-1047-... --touches tasks/gap-ac1047-criterion-fix-never-reached-store.md --json` ⇒ `peers: []`、`mentions: []` ⇒ **separate（无 peer）**。

**落点与做法**：经 provider ABI 写 store——`node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-1047 --criterion <逐字取自 goal 分支> --expect <逐字取自 goal 分支> --origin <现有 origin，或在其后追加本轮读数> --root /data/home/yale/work/quay`（或等价 `goal_write` MCP）；⛔ 不手改 `goals/*.md`、⛔ 不重写/缩改判据文案。store 写面在主检出（author），driver 的 doc→develop 同步会把记录带到 develop。

**已知但不属本任务交付物的观测（如实记录，⛔ 不加进本任务的 AC）**：`goal gate --json` 的 pass payload 只含 `reason: "acceptance passed (exit 0)"` + `evaluationRoot` + `treeSha`（实测 2026-12-23T17:05:59Z），**不含判据 stdout**；判据自己打印的 judged set 在 gate 台账上不可见（台账层的空绿）。本任务的归因证据取"直接逐字执行判据"，该 payload 缺口若要修是另一条机制（`packages/quay/src/core/goal-store.ts` 的 event payload + 其测试），另案处理。

## AC

- [x] AC1｜store 记录的 `criterion`/`expect` 与 goal 分支逐字相同，且只有这两块可 diff：`node -e 'const cp=require("child_process");const q=r=>JSON.parse(cp.execFileSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1047","--json","--root",r],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}));const a=q("/data/home/yale/work/quay"),b=q("/home/yale/work/quay-worktrees/goal-GOAL-926");for(const k of ["criterion","expect"]){if(a[k]!==b[k]){console.error("DIFF "+k);process.exit(1)}}console.log("criterion+expect identical")'` ⇒ 打印 `criterion+expect identical`、exit 0；且 `id/goal/kind/status` 四字段与写前逐字相同（`status` 仍 `active`）、`git show author:goals/AC-1047-*.md` 与写前的 diff 只含 criterion/expect 两块。贴比较输出与 `git diff`。
- [x] AC2｜判据在 gate 读取的 store 上 pass 且打印可归因 judged set：①`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1047 --json --root /data/home/yale/work/quay` ⇒ JSON `verdict: "pass"`（贴完整 JSON 与 timestamp）；②把该记录里的 `criterion` 字符串逐字抽出直接执行（cwd 与 gate 相同：goal 判据 worktree）⇒ **exit 0**，stdout 为 judged-set JSON，含 **6** 条、每条 `artifactRoots` 指向真实根、`missing: []`（贴 stdout 全文）。⛔ 不接受只贴 `verdict:"pass"` 而无 judged set 的"空绿"。
- [x] AC3｜判据仍可被取假（⛔ 不是改成必过）：在 hermetic 临时 git 仓库（⚠️ 不在本仓库、不改 canonical checkout）用**同一份修正文本**跑两臂——(a) active goal 下一条 draft AC 点名 `scripts/analysis/absent-everywhere.mjs`、无 todo/ready 载体、三条根都不存在 ⇒ **exit 1** 且 stderr 点名该 AC 与其缺失路径；(b) 探针不可读（例如 goal 分支 ref 存在但其对象损坏，或 `git rev-parse --verify --quiet` 返回非 0/1）⇒ **exit 3**（NOT-EVALUATED），⛔ 不折成 0 或 1。贴命令、exit 码、stderr 首行。
- [x] AC4｜六条产物仍在 goal 分支、canonical checkout 仍无（证明 pass 来自三条根规则，不是把空壳搬进主检出）：逐条 `git cat-file -e goal/GOAL-926:<path>` ⇒ **6/6 exit 0**；canonical checkout `[ -e <path> ]` ⇒ **6/6 为假**；本任务 diff 不含这六个路径。贴路径清单与两列结果。
- [x] AC5｜store 与 goal 分支在判据块上不再分叉：`goal show AC-1047 --json` 的 `criterion`/`expect` 在 `--root /data/home/yale/work/quay` 与 `--root <goal 判据 worktree>` 两处逐字相同（命令同 AC1，换成写后读）；并核 `git show develop:goals/AC-1047-*.md` 的这两块亦相同（doc→develop 同步后）。若任一处不同，贴差异并写明哪侧为准（⛔ 不允许两侧并存而不报告）。

## DoD

- [x] 修正已提交在 store 分支（主检出 author）并随 doc→develop 同步可见：`git show develop:goals/AC-1047-*.md` 与 `git show author:goals/AC-1047-*.md` 的 criterion/expect 块均含三条根与三值探针，且与 `1325044b1` 的对应块逐字一致。
- [x] AC2 的 gate pass 连跑两次（间隔 ≥1 轮），两次 `verdict: "pass"` 且两次直接执行判据的 judged set 一致——证明不是一次偶发绿。
- [x] AC3 的红/不可评估两臂证据贴在任务体（命令 + exit + stderr 首行），且与 AC2 用同一份判据文本。
- [x] 未发生任何状态翻转：AC-1033/AC-1037/AC-1038/AC-1039/AC-1040/AC-1041 仍 `draft`，GOAL-926 仍 `active`，六个产物路径在 canonical checkout 仍不存在（一条命令可查，贴读数）。
- [x] 该轴仍暗，理由：本任务只把一条既有判据记录逐字落到 gate 读取的 store（+ 取假臂与归因读数），不新增生产模块、不改判据逻辑、不动依赖边，L_D/L_G 不因本改动移动；L_T 由 AC2 的 gate 读数与逐字执行输出直接覆盖。

## Touches

- `goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md`
- `tasks/gap-ac1047-criterion-fix-never-reached-store.md`

该轴仍暗,理由:本任务只把一条既有判据记录逐字落到 gate 读取的 store 并给出取假臂/归因读数，不新增生产模块、不改判据逻辑、不动依赖边 ⇒ L_D/L_G 不因本改动移动；L_T 由 AC2 的 gate 读数与逐字执行输出直接覆盖。

## Evidence

**执行轮**：2026-12-23T17:08Z 起（本地 2026-12-24），worker worktree `/home/yale/work/quay-worktrees/gap-ac1047-criterion-fix-never-reached-store`（`task/gap-ac1047-criterion-fix-never-reached-store`，分叉自 `goal/GOAL-926`，已 `merge develop`）。

### 落地读数（provider ABI，非手改 `goals/*.md`）
- `node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-1047 --criterion <逐字取自 goal/GOAL-926> --expect <逐字取自 goal/GOAL-926> --root /data/home/yale/work/quay`（criterion/expect 以 argv 直接传递，无 shell 引号改写）⇒ stdout `wrote AC-1047`，**exit 0**；写面自动提交 **`e82eeae6f goals: AC-1047 field:criterion,expect by cli:88624`**（author）。`--origin` 未传 ⇒ 沿用写前原文，这正是 AC1「diff 只有两块」成立的原因。
- doc→develop 同步已收敛：`git rev-list --count develop..author` = **0**；`git merge-base --is-ancestor e82eeae6f develop` ⇒ **YES**（develop 顶端 = `e82eeae6f`）。
- 长度读数：`criterion` 3493 → **6356**；`expect` 372 → **1088**。

### AC1 — store 与 goal 分支逐字相同，diff 只有 criterion/expect 两块
```
$ node -e '<AC1 命令：q("/data/home/yale/work/quay") vs q("<goal 判据 worktree>")>'
criterion+expect identical
exit=0
```
- 四字段写前/写后比较输出：`{"id":true,"goal":true,"kind":true,"status":true}`（`AC-1047 / GOAL-926 / criterion / active`）。
- `git show author:goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md` 与写前快照 `diff -u`：hunk 只有 `@@ -12,6 +12,14 @@` 与 `@@ -24,18 +32,54 @@`；**唯一变动的顶层字段行是 `expect:`**（`-expect: Exits 0 only when …` → `+expect: >-`），其余全部是 criterion 块体内的注释行/`execRoot` 行/两行替换与 expect 块体重写 —— 都在两块之内，`origin`/`statusLog`/`fidelity`/`activatedAt` 一字未动。
- 与 `1325044b1` 逐字一致（经 ABI 解析后比较）：`criterion: author===1325044b1 -> true | goalWorktree===1325044b1 -> true (len 6356/6356/6356)`；`expect: author===1325044b1 -> true | goalWorktree===1325044b1 -> true (len 1088/1088/1088)`。

### AC2 — gate 读取面 pass 且打印可归因 judged set（连跑两次）
第 1 次（17:10:03.633Z）：
```
verdict=pass  timestamp=2026-12-23T17:10:03.633Z
payload={"reason":"acceptance passed (exit 0)","evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-926","treeSha":"fe1b0cb82549abc3152cc05dad08e1d9a2f4e238"}
```
第 2 次（17:13:47.374Z，间隔 3m44s ≥ 1 轮）完整 JSON：
```json
{
  "id": "AC-1047",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-23T17:13:47.374Z",
  "dryRun": false,
  "event": {
    "id": "fa1bed6d-f65d-4291-b602-c27f968abc27",
    "item_id": "AC-1047", "pipeline_id": "AC-1047", "gate": "goal",
    "actor": "goal-cli", "verdict": "pass", "timestamp": "2026-12-23T17:13:47.374Z",
    "payload": {
      "reason": "acceptance passed (exit 0)",
      "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-926",
      "treeSha": "fe1b0cb82549abc3152cc05dad08e1d9a2f4e238"
    }
  }
}
```
② 把该记录的 `criterion` 字符串逐字抽出、在 gate 的同一 cwd（`evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-926`）直接执行 ⇒ **exit 0**，stdout 全文：
```json
{"activeGoals":["GOAL-918","GOAL-920","GOAL-926"],"drafts":6,"artifactRoots":["/data/home/yale/work/quay","/data/home/yale/work/quay-worktrees/goal-GOAL-926"],"judged":[{"ac":"AC-1033","goal":"GOAL-926","artifactRoots":{"scripts/analysis/goal926-claim-readiness-check.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1037","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-lease-liveness.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1038","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-settlement-recovery.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1039","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-shadow-driver-observation.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1040","goal":"GOAL-926","artifactRoots":{"plugin/test/goal926-multicheckout-validation.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1041","goal":"GOAL-926","artifactRoots":{"scripts/analysis/goal926-multicheckout-evidence-check.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false}]}
```
⇒ **6 条 judged**、每条 `missing: []`、`artifactRoots` 各指向真实根（`/data/home/yale/work/quay-worktrees/goal-GOAL-926`）。同一判据在 canonical checkout cwd 直接执行亦 exit 0（`artifactRoots:["/data/home/yale/work/quay"]`，六条解析为 `refs/heads/goal/GOAL-926:<path>`）⇒ 两条根臂各自独立可用。两次直接执行的 judged set **逐字节相同**（`diff` 空输出）。

### AC3 — 判据仍可被取假（hermetic 临时 git 仓库，同一份修正文本）
- **(a) 红臂**（active goal 下一条 draft AC 点名 `scripts/analysis/absent-everywhere.mjs`，无 todo/ready 载体，三条根均无该路径）⇒ **exit 1**，stderr 首行：
  `UNMET: 1 of 1 artifact-naming draft AC(s) name a file absent from every judged root (/tmp/ac1047-herm-a-7MFVGX plus the draft goal own refs/heads/goal/<goal>) with no todo/ready task carrying goal_ac: AC-9001 (GOAL-926) -> scripts/analysis/absent-everywhere.mjs`
- **(b) 不可评估臂**（探针读不动载体：判据根上该路径的树探针返回 `EACCES` 而非 `ENOENT` ⇒ 第三态）⇒ **exit 3（NOT-EVALUATED）**，stderr 首行：
  `NOT-EVALUATED: artifact presence undecidable for 1 draft AC(s) (a judged root or the goal branch ref could not be read): AC-9001 (GOAL-926) -> scripts/analysis/absent-everywhere.mjs`
- **诚实读数（AC 举的另一个形状在本机 git 上不产生第三态）**：goal 分支 ref 存在但其对象损坏时，`git rev-parse --verify --quiet` 对 `refs/heads/goal/GOAL-926` 返回 **0**、对 `refs/heads/goal/GOAL-926:<path>` 返回 **1**（该 git 版本把「对象缺失」答成「这棵树里没有该路径」），故该形状落在 **exit 1（UNMET）**——是**红**，⛔ 不是绿；第三态由上面的 EACCES 臂给出。两臂都未被折成 0。

### AC4 — 六条产物仍在 goal 分支、canonical checkout 仍无
```
path | git cat-file -e goal/GOAL-926:<path> | canonical [ -e <path> ]
scripts/analysis/goal926-claim-readiness-check.mjs        | exit0 | absent
plugin/test/claim-lease-liveness.test.mjs                 | exit0 | absent
plugin/test/claim-settlement-recovery.test.mjs            | exit0 | absent
plugin/test/claim-shadow-driver-observation.test.mjs      | exit0 | absent
plugin/test/goal926-multicheckout-validation.test.mjs     | exit0 | absent
scripts/analysis/goal926-multicheckout-evidence-check.mjs | exit0 | absent
goal 分支成立 6/6 ; canonical 存在 0/6
```
本任务自身提交的文件数 = **0**（`anti-drift-touches-check` 读数 `0 actual file(s)`）⇒ diff 不含这六个路径，pass 来自「三条根」规则而不是把空壳搬进主检出。
（读数校正/防误读：这六个路径**在 task 分支上是存在的**——该 worktree 分叉自 `goal/GOAL-926`，产物随分叉点继承；它们在 `develop`/`author` ref 里均不存在（`git cat-file -e develop:<path>` ⇒ `does not exist in 'develop'`），canonical checkout 工作树亦不存在 ⇒ AC4 的两列读数取的是 canonical checkout，不是 task 分支。）

### AC5 — store 与 goal 分支在判据块上不再分叉
- `goal show AC-1047 --json` 的 `criterion`/`expect` 在 `--root /data/home/yale/work/quay` 与 `--root /home/yale/work/quay-worktrees/goal-GOAL-926` 两处**逐字相同**（同 AC1 命令，写后读）。
- `git show develop:goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md` 的这两块亦与 `1325044b1` 逐字一致（develop 顶端即 `e82eeae6f`）。两侧无并存差异。

### DoD 读数
- **无状态翻转**：`AC-1033 / AC-1037 / AC-1038 / AC-1039 / AC-1040 / AC-1041` 全部 `status=draft`；`GOAL-926` `status=active`；`AC-1047` `status=active`；六个产物路径在 canonical checkout `[ -e ]` **6/6 为假**（上表第二列）。
- **预合并检查（worker 侧）**：`registry-bare-filename-scan.ts --check --root <worktree>` ⇒ **exit 0**（`PASS … referenced script(s)`，dead set 0）；`anti-drift-touches-check.ts --task … --merge-target goal/GOAL-926` ⇒ **`ANTI-DRIFT OK … 0 actual file(s), all within declared Touches (2 glob(s))`**；scoped 门 `scripts/test.sh --for-task gap-ac1047-criterion-fix-never-reached-store --allow-thin` ⇒ **EXIT=0（tests 32 / pass 32 / fail 0）**。dist 由**真实 build 步骤**（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）在跑门之前生成，⛔ 不是在测试内构建（`PREBUILT_DIST_MISSING` 已由该构建步骤消除，非绕过）。
- 说明（不属本任务交付物）：`goal gate --json` 的 pass payload 仍只含 `reason/evaluationRoot/treeSha`，不含判据 stdout —— 本任务的归因证据取「直接逐字执行判据」，该 payload 缺口另案。

### ADR-007 dark axis
该轴仍暗,理由:本任务只把一条既有判据记录逐字落到 gate 读取的 store 并给出取假臂/归因读数，不新增生产模块、不改判据逻辑、不动依赖边 ⇒ L_D/L_G 不因本改动移动；L_T 由 AC2 的 gate 读数与逐字执行输出直接覆盖。
