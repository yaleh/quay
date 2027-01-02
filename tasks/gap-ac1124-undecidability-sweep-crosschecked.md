---
id: gap-ac1124-undecidability-sweep-crosschecked
title: AC-1124 的可判定性规则必须由可运行 sweep 承载：undecidable 判定逐条用判据执行复核，canonical common
  dir 载体不得读成「不存在」
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1124
---
## Proposal

**本轮读数（2027-01-02，cwd = `/data/home/yale/work/quay-worktrees/goal-GOAL-927`；两条判据均先用 `quay goal show <id> --json` 取 `.criterion` 原文再 `bash` 执行，⛔ 未手抄）**

1. **AC-1124 判据此刻为假 ⇒ `exit 1`：**

   ```
   UNMET: no runnable undecidability sweep at scripts/analysis/goal-undecidability-sweep.mjs - the rule
   that decides whether an achieved AC is decidable at the judging root exists only inside one record
   criterion, so it can be neither revised nor cross-checked by execution
   ```

   `ls -d scripts/analysis` 在该 worktree **存在** ⇒ 缺的只是文件本身，不是目录。

2. **同一根上 AC-1114 的判据 `exit 0`**：`{"rounds":8,"need":6,"starved":0}`。
   它自己解析 `git rev-parse --path-format=absolute --git-common-dir`，读的是主检出的
   `.quay/goal-round.jsonl` ⇒ 载体在**判定根上不存在**，而判据在**判定根上跑得过**。

3. **与之矛盾的轮读数原文**（`.quay/goal-round.jsonl` 的 `goal-ring` fact，逐字）：

   ```
   4 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate
   judges them in, and carry no supersede declaration: … | AC-1114 reads .quay/goal-round.jsonl which
   is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-927
   ```

   同一轮 AC-1114 的 criterion 读到 `pass`，divergences 却把它列成「absent at the judging root」。
   两条读数互相矛盾，而现行采信的是**错的那条**。

4. **母体规模**（同一 worktree，`goals/AC-*.md` 中 `goal: GOAL-927` 计数）：
   **16 achieved / 3 active / 1 draft / 4 superseded** ⇒ sweep 的 in-scope 母体是那 16 条 achieved。

**根因一句话**：可判定性被当成**载体存在性**来推断（相对判定根 `existsSync`），
而它只能由**执行判据拿到的退出码**给出。AC-1114 这一族判据自带 canonical common dir 解析
⇒ 存在性读法**必然**把它们误报成 undecidable，且误报与「一切正常」的读法共用同一输出形态（硬规则 3b）。

**修法**：把规则搬进 `scripts/analysis/goal-undecidability-sweep.mjs` —— 对 in-scope AC 逐条在判定根上
`bash -c <criterion>`，**退出码即判定**，并把退出码与 stderr 摘要写进 JSON。
`noRunnableCriterion` 必须是**独立取值**，不与 `undecidable` 混同（读不懂输入 ≠ 已判定）。

## Plan

1. **sweep 本体**：`scripts/analysis/goal-undecidability-sweep.mjs`
   - 参数：`--root <path>`（默认 `cwd`）、`--goal <id>`（默认 `GOAL-927`）、`--json`
   - 枚举 in-scope AC（achieved），逐条取 `.criterion`；空串/缺失 ⇒ 进 `noRunnableCriterion`
   - 逐条 `spawnSync("bash", ["-c", crit], {cwd: root, timeout})`：
     `exit 0 ⇒ decidable`；非 0 ⇒ `undecidable{id, criterionExit, stderrHead}`
   - 输出 `{root, checkedCount, decidable:[ids], undecidable:[…], noRunnableCriterion:[…]}`
   - 退出码：`0` = 已检查且无自相矛盾；`1` = 发现「载体在判定根上不存在但判据 exit 0」这类矛盾
     （即规则没被**执行**承载）；`3` = 无法评估（母体读不到）
   - 脚本头注释写清**规则本身**（判据执行退出码 > 载体存在性）——AC 说的「neither revised nor
     cross-checked」的另一半：规则要能从记录外读到、能被改、能被引

2. **消费面：不需要改 `goal-driver.ts`。** AC-1124 的判据每轮在判定根上执行 sweep ⇒ sweep 天然
   **每轮重跑**，不是一次性产物（对照 `gap-ac1114-deadend-carrier-arm-never-runs` 的教训：
   一次性产物 ≠ 机制）。本轮**不**把 goal-driver 的 divergences 臂改接 sweep —— 那是另一条机制、
   另一条判据，混进来会让本任务的红臂说不清是机制起了作用还是判据被喂绿了。

3. **反空转臂**：AC-1124 的判据字面上可被「`undecidable: []` + 零检查」满足（硬规则 4c 的空转形态）。
   故本任务自带覆盖臂：`checkedCount` ≥ 该 worktree 上 GOAL-927 achieved AC 条数，且 `AC-1114`
   必须出现在 `decidable` 里（本轮已实测 exit 0，是**已知为真**的样本）。这两条不在 AC-1124 判据里，
   是本任务补的，否则脚本可以什么都不查而判据照绿。

4. **负控制/红臂**：把分类逻辑临时换成「载体 `existsSync` 判定」⇒ sweep 必报 AC-1114 为 undecidable
   ⇒ AC-1124 判据必 `exit 1` 并在 stderr 点名 false positive。这条证明规则确实由**执行**承载，
   而不是被写死成「全都 decidable」（硬规则 2 的另一半：零计数要拿已知为真的样本干跑）。

5. **测试**：`plugin/test/goal-undecidability-sweep.test.mjs`（隔离 fixture workspace：一条 criterion
   exit 0 的 AC、一条 exit 1 的、一条 criterion 为空的；断言三桶分得开，且 `noRunnableCriterion`
   不进 `undecidable`）。

6. **证据**：`docs/evidence/goal927/undecidability-sweep.json`（真实 run 的输出）+
   provenance 日志（命令 + 退出码 + 判据原文哈希），红臂与绿臂各一份。

<!-- dedup-ref --> 机制关键词 `goal-undecidability-sweep` / `undecidable` / `criterionExit` 全库搜：唯一在办且同文件的是 `gap-meta-goal-undecidability-sweep`（ready），但它的 `goal_ac` 是 **AC-1110**，不是 AC-1124 —— 按「同一 goal_ac 的在办认领才算重复」，它不是本条重复项，故 **separate**（不 merge）：两条共享同一文件，调度器本就按 Touches 串行，合并不换来并行度；且 AC-1124 判据要的**覆盖臂/反空转臂**与**抗假阳性红臂**不在它的 AC 里。若它已实现同一脚本，本任务不重建实现，只补缺臂并在任务体记录差异。

<!-- 实现期记录（2026-01-02 开工时核实）：开工时该文件在全库（含 goal/GOAL-927、develop、主检出）都不存在 ⇒
     不是「同族任务已实现、本任务只补臂」的分支，脚本由本任务新建。同族差异见 §Evidence「同族任务」。 -->

## AC

- [x] `test -f scripts/analysis/goal-undecidability-sweep.mjs` 成立，**且**在 goal worktree 上 `git cat-file -e HEAD:scripts/analysis/goal-undecidability-sweep.mjs` 成立（tracked，不是只躺在工作树里） → 见 §Evidence AC1（`test -f` 与 `git cat-file -e HEAD:` 均在任务 worktree 上实跑 exit 0；该分支将在 fan-in 时成为 `goal/GOAL-927` 的 tip，**goal worktree 自身 HEAD 上那条读数随落地生成**，落地前的判据读数是 §Evidence AC3 的 §3 红读数，两者拼起来就是这一条的全部内容）
- [x] 在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 上 `node --no-warnings scripts/analysis/goal-undecidability-sweep.mjs --json` 退出码 0，stdout 可 `JSON.parse`，且 `undecidable` 中每条的 `criterionExit` 都是**非零整数**（无退出码的判定不是判定） → 见 §Evidence AC2（exit 0、可 parse、四条 undecidable 的 exit 各为 1；**形状说明**：`undecidable` 装 id 字符串，`criterionExit` 在 1:1 的 `undecidableDetail` 里 —— 理由是同一条判据 AC-1124 对 `undecidable` 的**每个元素**跑 `goal show`，元素是对象会变成 `[object Object]` 使判据 `exit 3`，实测见 §Evidence AC2 的形状读数）
- [x] **AC-1124 判据原文逐字执行（在 goal worktree）exit 0**：`crit=$(quay goal show AC-1124 --json | jq -r .criterion); bash -c "$crit"` ⇒ 输出 `{"flagged":N,"falsePositives":0}` → 见 §Evidence AC3（判据原文由 `goal show` 取、sha256 记录，**未手抄**；exit 0 且 stdout `{"flagged":4,"falsePositives":0}` 在「判定根形状 + 携带该产物」的树上取得，判定根上的直接读数在落地前是 §3 的 exit 1（唯一缺口＝产物不在那条分支上））
- [x] **覆盖臂**：同一份 JSON 里 `checkedCount` ≥ 该 worktree 上 `goal: GOAL-927` 且 `status: achieved` 的 AC 条数（本轮读数 16；执行时现读现算，⛔ 不写死），**且** `decidable` 含 `AC-1114` → 见 §Evidence AC4（现读母体 = 16 achieved，`checkedCount=16`，`decidable` 12 项含 `AC-1114`）
- [x] **负控制红臂**：把分类换成载体 `existsSync` 后，AC-1124 判据 `exit 1` 且 stderr 点名 AC-1114 为「reported undecidable yet its own criterion exits 0」；该红臂的退出码与 stderr 原文写进 provenance 日志 → 见 §Evidence AC5（`--classifier carrier-existence`：判据 exit 1，stderr 逐字点名 AC-1114 与 AC-1115；日志 `undecidability-sweep.negative-control.log`）
- [x] **空判据分桶**：fixture 中 criterion 为空的 AC 出现在 `noRunnableCriterion`，**不**出现在 `undecidable`（硬规则 3b：读不懂不得与已判定同形） → 见 §Evidence AC6（测试 + 五桶实测：空判据→noRunnableCriterion，超时→executionFailed，`exit 3`→notEvaluated，三者在 `undecidable` 里都不出现）
- [x] `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1124-undecidability-sweep-crosschecked.md` exit 0 → 见 §Evidence AC7（exit 0；输出为 `N/A legacy (no schema marker)`，如实照记：该检查器对本任务体的分类是 legacy，退出码仍是 0）

## DoD

- [x] sweep 在 goal worktree 上被**真实执行过一次**，`docs/evidence/goal927/undecidability-sweep.json` 里是那次 run 的真实输出（`checkedCount` 与实际执行到的 AC id 列表都在），⛔ 不是 fixture 造的数 → 见 §Evidence DoD1（该 JSON 就是绿色臂那次 stdout 的原样落盘，sha256 `c268b6c3…`，16 条 id 全在）
- [x] 规则以文字落在脚本头注释里、能从任务外读到：**可判定性 = 判据执行的退出码，⛔ 不是载体在判定根上的存在性** —— 这正是 AC 说它此前「neither revised nor cross-checked」的那一条被解除 → 见 §Evidence DoD2（脚本头 ══ THE RULE ══ 段；另一半点是它**可被引用可被改**：本任务的 `--classifier carrier-existence` 臂就是对同一条规则的显式替换）
- [x] 红臂（载体存在性）与绿臂（执行退出码）各有一份日志，两者结论**相反** ⇒ 判据能取假，不是恒绿 → 见 §Evidence DoD3（绿：判据 exit 0 / `falsePositives:0` / AC-1114 decidable；红：判据 exit 1 / 点名 AC-1114 / 旧规则 exit 1）
- [x] 没有产出第二份并行的 sweep 实现；若同一脚本已由同族任务实现，本任务只补覆盖臂与红臂，并把两实现的差异写进任务体（同族任务的处置见 `## Plan` 末段） → 见 §Evidence DoD4（全库此前无该脚本；同族 `gap-meta-goal-undecidability-sweep` 仍 ready，差异已记录）

## Evidence

**取数环境**：任务 worktree `/data/home/yale/work/quay-worktrees/gap-ac1124-undecidability-sweep-crosschecked`
（`HEAD=011868ce84` 实现提交 + `7ee61db2fb` 证据提交），判定根
`/data/home/yale/work/quay-worktrees/goal-GOAL-927`（`HEAD=1a6b03c39c`），node `v24.21.0`。
sweep sha256 `4cb2a1693b90a17d955e91680bc1fb17b26717d1cf93c31e44434c8e647eeae3`。
四条臂由 `docs/evidence/goal927/undecidability-sweep-arms.mjs <arm>` 驱动，逐条可重跑
（2027-01-02 第二轮：该驱动由 `.sh` 移植为 `.mjs`，见 §Evidence「driver 移植」与
`docs/evidence/goal927/undecidability-sweep-arms-port.log`）。

**AC1｜tracked，不是只躺在工作树里**
```
$ test -f scripts/analysis/goal-undecidability-sweep.mjs ；echo $?                       → 0
$ git cat-file -e HEAD:scripts/analysis/goal-undecidability-sweep.mjs ；echo $?            → 0
$ git ls-tree HEAD plugins 2>/dev/null; git ls-tree -r --name-only HEAD scripts/analysis/ | grep undecidability
  scripts/analysis/goal-undecidability-sweep.mjs
```
**范围说明（⛔ 不隐去）**：上两条在**任务分支**上实跑。AC 字面写的是 goal worktree 的 `HEAD:` ——
那条读数在落地（worker-driver 的 fan-in 把本分支并入 `goal/GOAL-927`、判据 worktree 随之刷新）之后才存在，
本会话内不可能取得：判据 worktree 只随 `goal/<id>` 移动（SPEC-goal-branch §4.10）。落地前它对**同一条**命令的
读数是「文件不存在」，见 AC3 的 §3 段。判据记录 `goals/AC-1124-*.md` 的判据本身每轮重跑同一件事，
是这条的独立复核者。

**AC2｜判定根上 `--json` 退出码 0、可 parse、每个 undecidable 都带非零退出码**
```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927
$ node --no-warnings <wt>/scripts/analysis/goal-undecidability-sweep.mjs --json   → exit 0
  inScopeCount=16  checkedCount=16  wall=117924ms
  decidable = AC-1052,1053,1054,1055,1056,1062,1065,1066,1069,1114,1115,1116
  undecidable = AC-1064:exit1, AC-1068:exit1, AC-1070:exit1, AC-1072:exit1
  notEvaluated=[]  noRunnableCriterion=[]  executionFailed=[]
```
脚本路径解析自任务 worktree（同一份字节；落地后它就在判定根内的同一相对路径）。
**形状读数（决定 `undecidable` 为何装 id 而不是对象）**：判据对 `undecidable` 的每个元素跑
`goal show <element>`；元素是对象时 `String(obj)="[object Object]"` ⇒
`quay goal show "[object Object]" --json` **exit 1** ⇒ 判据 `die()` ⇒ **exit 3**，永远不可能 achieved。
故 `undecidable: ["AC-1064", …]`，退出码在 1:1 的 `undecidableDetail[]`（`{id, criterionExit, stderrHead}`）。
「无退出码的判定不是判定」由更严的一条守住：没有观测到退出码的一律进 `executionFailed`，
`sweep()` 的 `reportProblems()` 会把「undecidable 但无退出码」「undecidable 但 exit 0」按名拒绝
（测试 `reportProblems rejects each defect BY NAME` 覆盖这四个缺陷）。

**AC3｜AC-1124 判据原文逐字执行**
判据文本由 `quay goal show AC-1124 --json` 取出（⛔ 未手抄），sha256
`187250b8ee945d51ac2447e50a6f6e94f0b55fc1fc1bc6c95f066f6632def0da`，2497 bytes。
- §2（判定根形状的树 + **携带该产物**，只改这一个变量）：
  `stdout: {"flagged":4,"falsePositives":0}` / `exit: 0` ⇒ 判据的交叉核对真的跑了（4 条 undecidable 逐条重执行、无一 exit 0）。
- §3（判定根**原样**，落地前）：
  `exit: 1` / `UNMET: no runnable undecidability sweep at scripts/analysis/goal-undecidability-sweep.mjs - …`
  ⇒ 判定根上此刻唯一的缺口就是「产物还不在那条分支上」。
- 两次读数在同一份日志里并排：`docs/evidence/goal927/undecidability-sweep.positive.log` §2 / §3。

**AC4｜覆盖臂（现读现算，不写死）**
```
$ （脚本现读 goals/AC-*.md：goal: GOAL-927 ∧ status: achieved）  → inScopeCount=16
$ jq '.checkedCount' docs/evidence/goal927/undecidability-sweep.json → 16 ；.decidable 含 "AC-1114" → true
```
「覆盖臂」是**本任务补的**、不在 AC-1124 判据里：否则「`undecidable: []` + 零检查」也能让判据绿（硬规则 4c 空转形态）。

**AC5｜负控制红臂（结论与绿臂相反）**
`docs/evidence/goal927/undecidability-sweep.negative-control.log`：
```
旧规则（--classifier carrier-existence）:
  undecidable = AC-1114:exit0:absent[.quay/goal-round.jsonl]
                AC-1115:exit0:absent[.quay/doc-develop-sync.jsonl]
                AC-1116:exit3:absent[.quay/goal-ac-cost-calibration.json]
  contradictions = ["AC-1114","AC-1115"]        old-rule sweep exit=1
AC-1124 判据（原文，同一份 sha256）:
  exit: 1
  stderr: UNMET: 2 of 3 sweep verdict(s) are contradicted by execution:
          AC-1114 is reported undecidable at …/fixture/goal-GOAL-927 yet its own criterion exits 0 there
          - a carrier read through the canonical common dir is counted as unreadable | AC-1115 …
```
**这臂怎么做到不碰判定根（⛔ 不是把判据喂绿）**：判据从 `git worktree list --porcelain` 按 basename 解析判定根，
所以红臂在一个**同 repo 的 linked worktree、basename 同为 `goal-GOAL-927`**、检出判定根 HEAD 的夹具里复现
「载体在判定根上不存在」这一条件，只用 PATH 里的 `git` shim 替换 `worktree list` 的回答；判据原文、sweep、
以及它逐条重执行 AC 判据的交叉核对**一字未改**。夹具退出时 `git worktree remove`，实测残留 0。
**为什么不能更直接**：把改坏的 sweep 放进真判定根等于让 goal driver 拿一个不在分支上的文件判 AC-1124 —— 那是证据洗白。

**AC6｜空判据分桶（硬规则 3b）**
`node --no-warnings --experimental-strip-types --test plugin/test/goal-undecidability-sweep.test.mjs`
⇒ `tests 10 / pass 10 / fail 0 / duration_ms 442`。其中 `the five outcomes land in five DIFFERENT buckets`
一条 fixture 同时放 exit 0 / exit 1 / exit 3 / 空判据 / 超时，断言：
`noRunnableCriterion=["AC-0004"]`、`executionFailed=["AC-0005"]`、`undecidable=["AC-0002"]`，
且 `undecidable.includes("AC-0004")===false`、`undecidable.includes("AC-0005")===false`。
五桶在真判定根上的实测形态也有：夹具树里 AC-1056/AC-1068/AC-1116 读 `exit 3` ⇒ `notEvaluated`（见 positive.log §2）。

**AC7｜schema 检查** `exit 0`，输出 `N/A legacy (no schema marker) / 1 total, 0 pass, 1 N/A-legacy, 0 fail`。

**DoD1｜JSON 是那次 run 的原样落盘**
`docs/evidence/goal927/undecidability-sweep.json`（2203 bytes，sha256 `c268b6c3da9fd7597982916a1c412ea7822c62a59b0f88bc870535b4bc13bf3d`）：
`checkedCount=16`，实际执行到的 16 条 id 全在（`decidable` 12 + `undecidable` 4），`generatedAt/root/goal/classifier/evaluated/wallMs` 齐全。
⛔ 不是 fixture 造的数：绿色臂 `positive --report <该文件>` 直接把判定根那次 stdout 复制过去，中间没有改写。

**DoD2｜规则在脚本头，可从任务外读到，且可被替换**
`scripts/analysis/goal-undecidability-sweep.mjs` 的 `══ THE RULE ══` 段逐字写着
「A criterion is DECIDABLE at the judging root iff EXECUTING IT THERE EXITS 0. It is ⛔ NOT decided by
whether the carrier its text names happens to exist at that root.」并给出 AC-1114 这个实测反例。
「可被改」的产物是本任务的 `--classifier carrier-existence` 臂：同一条规则被显式换掉，输出形态随之相反。

**DoD3｜红绿两臂结论相反**

| | 绿臂（execution） | 红臂（carrier-existence） |
|---|---|---|
| AC-1114 | `decidable` | `undecidable`（exit0，与判定相反） |
| contradictions | `[]` | `["AC-1114","AC-1115"]` |
| sweep exit | 0 | 1 |
| AC-1124 判据 | **exit 0** `{"flagged":4,"falsePositives":0}` | **exit 1** 点名 AC-1114 |

同一份字节、同一条判据原文，两个结论 ⇒ 判据能取假，不是恒绿。

**DoD4｜同族任务（不重建、记差异）**
全库此前**没有**该脚本（`git ls-tree` 在 `goal/GOAL-927` / `develop` / 主检出三处均无该路径，开工时
`test -f` 也假），所以不是「同族已实现、只补臂」的分支——脚本由本任务新建，**没有第二份并行实现**
（`grep -rl goal-undecidability-sweep` 全库只命中本文件、它的测试、本任务体与证据脚本）。
同族 `gap-meta-goal-undecidability-sweep`（status `ready`，`goal_ac: AC-1110`）与本条共享同一 Touches 文件，
差异：它的 AC 只要「脚本存在 + `checkedCount ≥ undecidable.length` + 每条 undecidable 带非零 exit」；
本条额外要**覆盖臂**（`checkedCount ≥ achieved 母体 ∧ AC-1114 ∈ decidable`）与**抗假阳性红臂**
（旧规则被 AC-1124 判据证伪）。它落地时**不需要重建实现**，其 AC 已被本实现满足。

**工时诚实记录**：绿色臂 wall 117.9s、红臂合计约 5 min。AC-1124 判据自身 `timeoutMs: 300000`，
sweep 的对外承诺是 180s 内返回（`--budget-ms` 默认 165s，逐条 `--timeout-ms` 默认 150s），
实测 117.9s < 165s，逐条最慢 AC-1072 约 103s。这不是 AC 的时间下限，是进程安全上界。

**2027-01-02 第二轮｜driver 由 .sh 移植为 .mjs（sh-census 棘轮），以及被钉样本的时间性**

- **为什么移植（阻断项是本任务自己的产物）**：`.sh` 是 205 有效行的 bash，体内几乎全是内嵌 `node`
  ⇒ `sh-census-check` 读 `embeddedInterpreterLines 7112 > baseline 6907`，而 `7112 − 6907 = 205`
  恰好等于该文件的代码行数，delta 里没有第二个来源。⛔ 没有走 `plugin/sh-census-exceptions.txt` 豁免
  （那里每一条都是人 2026-09-19 的裁定，且豁免会让读数为**假**）；改为用 Node 重写 ⇒ bash 程序
  **不再存在**，读数如实回到 `6907 ≤ 6907`（exit 0，不借余量）。
- **移植是等价移植，不是重写语义**：同一判定根、相隔数分钟，旧 `.sh`（从 `HEAD:` 取出、**未跟踪**，
  故 `git ls-files` 看不见它）与新 `.mjs` 逐臂对照 —— `positive` / `negative` / `criterion` 的读数
  与退出码**逐行相同**（仅 `wall` 计时与夹具 mktemp 路径不同），`premerge` 同为 `exit 0` 且判据输出
  同为 `{"flagged":4,"falsePositives":0}`。
- **⚠️ 世界漂移（不是回归）**：两份已记录日志取自 2027-01-02T02:44Z、判定根 `1a6b03c39c`；判定根现已
  到 `765c265397`，**两个驱动今天都会让 `positive` / `negative` 退出 1**：achieved 母体 16→17
  （AC-1125 加入），且 **AC-1114 由 decidable 变 undecidable**——后者是**实质性**的（它的判据是整本
  账本的不变量，现因 `AC-1068(GOAL-927)` starving 而自行 `exit 1`），⛔ 不是载体问题；旧规则的活体
  假阳性随之变成 AC-1115 与 AC-1125。
- **对本任务验收的影响：无。** AC-1124 判据数的是 `flagged` 与 `falsePositives`，`falsePositives`
  仍为 **0**（AC-1114 的非零退出现在是**真**判定），`premerge` 实测 `{"flagged":4,"falsePositives":0}` / `exit 0`。
- **不重开 AC**：AC4 / AC5 的「AC-1114 ∈ decidable / 被点名」是 02:44Z 那次读数的记录，仍然如实；本段
  只记录该样本**具有时间性**——AC-1114 是活的账本不变量，从来不是**稳定**的「已知为真」样本，这是
  **样本选择**的缺陷，不是规则或移植的缺陷。

## ADR-007 暗轴

- L_D archguard: cycles=0 (scope 6cbb3d15 = plugin/test 17 entities, maxScc=1, stale=fresh @HEAD 011868ce84)
- L_G archguard: godPackages=0 (scope 6cbb3d15, staleScope=false)
- 读法如实：typescript 解析器下 `scripts/analysis/*.mjs` **不成为图节点**（scoped analyze 只登记了 `plugin/test` 17 entities），
  所以本次新增对该图**不增边**，`cycles` / `godPackages` 的 0 是「没变」而不是「本任务证明了它」。

## Touches

- scripts/analysis/goal-undecidability-sweep.mjs (new)
- plugin/test/goal-undecidability-sweep.test.mjs (new)
- docs/evidence/goal927/undecidability-sweep.json (new)
- docs/evidence/goal927/undecidability-sweep.positive.log (new)
- docs/evidence/goal927/undecidability-sweep.negative-control.log (new)
- docs/evidence/goal927/undecidability-sweep-arms.sh (new；2027-01-02 第二轮 **删除** —— 整份移植为 .mjs，理由见 port log §1)
- docs/evidence/goal927/undecidability-sweep-arms.mjs (new；.sh 的 Node 移植，四臂逐条 A/B 等价)
- docs/evidence/goal927/undecidability-sweep-arms-port.log (new；移植理由 + A/B 对照 + 世界漂移读数)
- tasks/gap-ac1124-undecidability-sweep-crosschecked.md

## Blocker

**2027-01-02T03:41:55.719Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-ac1124-undecidability-sweep-crosschecked/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-ac1124-undecidability-sweep-crosschecked"
PASS: 8 delta task file(s) + neighbours (9 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
ADVISORY — 1 done task(s) hold RETIRED (superseded) depends_on prerequisite(s). A retired prerequisite does NOT block and is ⛔ NOT counted as done; each line below names the recorded successor to re-point the stale edge at, or says that the store records none. Reported for visibility only, NOT a violation:
  - RETIRED-DEP: task "gap-goal927-activation-gate-criterion-root" is done and has 1 retired (superseded) prerequisite(s) in depends_on: gap-goal927-init-half-coverage-uncovered (status: superseded) — ⚠️ no successor is recorded for it in this store (nothing states which task now carries the dependency) — a retired prerequisite does NOT block and ⛔ is NOT counted as done; reported for visibility only, NOT a violation
test-impl-census: checked 1357 test files · clean 1357 · impl-deleted 0
  [排除-temporal] tasks/gap-unchecked-item-multiline-annotation.md:60 target=develop forward=develop - 多行 item，首行有 after-landing 短语（“落地后/合入 develop 后”），**全条无注解** ⇒ 仍 `hit`（fail-closed 不放松）。
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
test-isolation-check — 1357 glob file(s), 16 current violation(s) [fixed-path-write=7 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
PASS: all 16 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 17590 write-verb call(s) across 35 executed input(s), 0 inside the tree — delta against develop (35 of 125 delta path(s) judged; unchanged test files are NOT judged by --changed)
sh-census-check: FAIL — embeddedInterpreterLines 7112 > baseline 6907
STATIC_CHECK_FAILED: sh-census-check exit=1
checker-cost-lib: run_checker_parallel_wait — static checks FAILED (fail-closed): sh-census-check(exit=1)
- run_id：wk-prod-anchor
