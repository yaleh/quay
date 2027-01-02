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

## AC

- [ ] `test -f scripts/analysis/goal-undecidability-sweep.mjs` 成立，**且**在 goal worktree 上 `git cat-file -e HEAD:scripts/analysis/goal-undecidability-sweep.mjs` 成立（tracked，不是只躺在工作树里）
- [ ] 在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 上 `node --no-warnings scripts/analysis/goal-undecidability-sweep.mjs --json` 退出码 0，stdout 可 `JSON.parse`，且 `undecidable` 中每条的 `criterionExit` 都是**非零整数**（无退出码的判定不是判定）
- [ ] **AC-1124 判据原文逐字执行（在 goal worktree）exit 0**：`crit=$(quay goal show AC-1124 --json | jq -r .criterion); bash -c "$crit"` ⇒ 输出 `{"flagged":N,"falsePositives":0}`
- [ ] **覆盖臂**：同一份 JSON 里 `checkedCount` ≥ 该 worktree 上 `goal: GOAL-927` 且 `status: achieved` 的 AC 条数（本轮读数 16；执行时现读现算，⛔ 不写死），**且** `decidable` 含 `AC-1114`
- [ ] **负控制红臂**：把分类换成载体 `existsSync` 后，AC-1124 判据 `exit 1` 且 stderr 点名 AC-1114 为「reported undecidable yet its own criterion exits 0」；该红臂的退出码与 stderr 原文写进 provenance 日志
- [ ] **空判据分桶**：fixture 中 criterion 为空的 AC 出现在 `noRunnableCriterion`，**不**出现在 `undecidable`（硬规则 3b：读不懂不得与已判定同形）
- [ ] `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1124-undecidability-sweep-crosschecked.md` exit 0

## DoD

- [ ] sweep 在 goal worktree 上被**真实执行过一次**，`docs/evidence/goal927/undecidability-sweep.json` 里是那次 run 的真实输出（`checkedCount` 与实际执行到的 AC id 列表都在），⛔ 不是 fixture 造的数
- [ ] 规则以文字落在脚本头注释里、能从任务外读到：**可判定性 = 判据执行的退出码，⛔ 不是载体在判定根上的存在性** —— 这正是 AC 说它此前「neither revised nor cross-checked」的那一条被解除
- [ ] 红臂（载体存在性）与绿臂（执行退出码）各有一份日志，两者结论**相反** ⇒ 判据能取假，不是恒绿
- [ ] 没有产出第二份并行的 sweep 实现；若同一脚本已由同族任务实现，本任务只补覆盖臂与红臂，并把两实现的差异写进任务体（同族任务的处置见 `## Plan` 末段）

## Touches

- scripts/analysis/goal-undecidability-sweep.mjs (new)
- plugin/test/goal-undecidability-sweep.test.mjs (new)
- docs/evidence/goal927/undecidability-sweep.json (new)
- docs/evidence/goal927/undecidability-sweep.positive.log (new)
- docs/evidence/goal927/undecidability-sweep.negative-control.log (new)
- tasks/gap-ac1124-undecidability-sweep-crosschecked.md