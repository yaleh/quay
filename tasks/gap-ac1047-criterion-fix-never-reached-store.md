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

- [ ] AC1｜store 记录的 `criterion`/`expect` 与 goal 分支逐字相同，且只有这两块可 diff：`node -e 'const cp=require("child_process");const q=r=>JSON.parse(cp.execFileSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1047","--json","--root",r],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}));const a=q("/data/home/yale/work/quay"),b=q("/home/yale/work/quay-worktrees/goal-GOAL-926");for(const k of ["criterion","expect"]){if(a[k]!==b[k]){console.error("DIFF "+k);process.exit(1)}}console.log("criterion+expect identical")'` ⇒ 打印 `criterion+expect identical`、exit 0；且 `id/goal/kind/status` 四字段与写前逐字相同（`status` 仍 `active`）、`git show author:goals/AC-1047-*.md` 与写前的 diff 只含 criterion/expect 两块。贴比较输出与 `git diff`。
- [ ] AC2｜判据在 gate 读取的 store 上 pass 且打印可归因 judged set：①`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1047 --json --root /data/home/yale/work/quay` ⇒ JSON `verdict: "pass"`（贴完整 JSON 与 timestamp）；②把该记录里的 `criterion` 字符串逐字抽出直接执行（cwd 与 gate 相同：goal 判据 worktree）⇒ **exit 0**，stdout 为 judged-set JSON，含 **6** 条、每条 `artifactRoots` 指向真实根、`missing: []`（贴 stdout 全文）。⛔ 不接受只贴 `verdict:"pass"` 而无 judged set 的"空绿"。
- [ ] AC3｜判据仍可被取假（⛔ 不是改成必过）：在 hermetic 临时 git 仓库（⚠️ 不在本仓库、不改 canonical checkout）用**同一份修正文本**跑两臂——(a) active goal 下一条 draft AC 点名 `scripts/analysis/absent-everywhere.mjs`、无 todo/ready 载体、三条根都不存在 ⇒ **exit 1** 且 stderr 点名该 AC 与其缺失路径；(b) 探针不可读（例如 goal 分支 ref 存在但其对象损坏，或 `git rev-parse --verify --quiet` 返回非 0/1）⇒ **exit 3**（NOT-EVALUATED），⛔ 不折成 0 或 1。贴命令、exit 码、stderr 首行。
- [ ] AC4｜六条产物仍在 goal 分支、canonical checkout 仍无（证明 pass 来自三条根规则，不是把空壳搬进主检出）：逐条 `git cat-file -e goal/GOAL-926:<path>` ⇒ **6/6 exit 0**；canonical checkout `[ -e <path> ]` ⇒ **6/6 为假**；本任务 diff 不含这六个路径。贴路径清单与两列结果。
- [ ] AC5｜store 与 goal 分支在判据块上不再分叉：`goal show AC-1047 --json` 的 `criterion`/`expect` 在 `--root /data/home/yale/work/quay` 与 `--root <goal 判据 worktree>` 两处逐字相同（命令同 AC1，换成写后读）；并核 `git show develop:goals/AC-1047-*.md` 的这两块亦相同（doc→develop 同步后）。若任一处不同，贴差异并写明哪侧为准（⛔ 不允许两侧并存而不报告）。

## DoD

- [ ] 修正已提交在 store 分支（主检出 author）并随 doc→develop 同步可见：`git show develop:goals/AC-1047-*.md` 与 `git show author:goals/AC-1047-*.md` 的 criterion/expect 块均含三条根与三值探针，且与 `1325044b1` 的对应块逐字一致。
- [ ] AC2 的 gate pass 连跑两次（间隔 ≥1 轮），两次 `verdict: "pass"` 且两次直接执行判据的 judged set 一致——证明不是一次偶发绿。
- [ ] AC3 的红/不可评估两臂证据贴在任务体（命令 + exit + stderr 首行），且与 AC2 用同一份判据文本。
- [ ] 未发生任何状态翻转：AC-1033/AC-1037/AC-1038/AC-1039/AC-1040/AC-1041 仍 `draft`，GOAL-926 仍 `active`，六个产物路径在 canonical checkout 仍不存在（一条命令可查，贴读数）。
- [ ] 该轴仍暗，理由：本任务只把一条既有判据记录逐字落到 gate 读取的 store（+ 取假臂与归因读数），不新增生产模块、不改判据逻辑、不动依赖边，L_D/L_G 不因本改动移动；L_T 由 AC2 的 gate 读数与逐字执行输出直接覆盖。

## Touches

- `goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md`
- `tasks/gap-ac1047-criterion-fix-never-reached-store.md`
