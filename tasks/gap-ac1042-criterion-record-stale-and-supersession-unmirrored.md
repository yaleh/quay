---
id: gap-ac1042-criterion-record-stale-and-supersession-unmirrored
title: AC-1042 的判据记录仍是 2026-12-21 那笔 exited-not-landed 之前的原文，且 AC-1044 已声明的
  supersedes 从未写回它 ⇒ 每轮红、每轮重派；终态需人裁定 retire 或 keep
status: superseded
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-26
  superseded_by:
    - gap-goal-supersede-mirror-and-gate-population
  superseded_reason: AC-1042 已按 retire 写入：status superseded、superseded-by
    AC-1044（commit 60901fbdc，2026-12-26）；criterion-level supersede 镜像测试与 gate
    人口由 gap-goal-supersede-mirror-and-gate-population 承接。
goal_ac: AC-1042
---
**一句话**：AC-1042 今天红在 GOAL-927（canonical store 的真实状态），但它**记录里在生效的 criterion 文本**仍是 2026-12-21 那笔 `exited-not-landed` 之前的原文；同时 AC-1044 已逐字声明 `supersedes: [AC-1042]`，而这条 supersession 从未写回 AC-1042 的记录。两层都不是本轮读数能自愈的，goal-driver 因此每轮重派同一个 AC。

## Finding

### 一、本轮读数（canonical store，cwd=`/data/home/yale/work/quay`）

criterion 文本取自 `goal_get AC-1042`，原样执行：

```
GOAL-927: 0 of 5 AC(s) are active/achieved, so the goal has no enforceable exit condition this round
EXIT=1
```

store 解析 = `/data/home/yale/work/quay/goals`，`activeGoals=4`（GOAL-918 / GOAL-920 / GOAL-926 / GOAL-927）。红的状态：GOAL-927 `status: active`（`activatedAt: 2026-12-24T08:12:32.921Z`，用户当日明确授权创建并激活），名下 AC-1052..AC-1056 五条全 `status: draft`，而其正文 `## 退出条件` 恰好点名这五条。

同一段 criterion 在 `quay-worktrees/goal-GOAL-926` 快照（380 条 AC，含 GOAL-926/GOAL-927/AC-1042/AC-1044）里返回同一行 `GOAL-927: 0 of 5` / `EXIT=1`。⇒ 本轮两处读数一致，**不是** AC-1044 origin 里记录的「在 goal worktree 快照上读错 store」那个旧实例；红是权威 store 的真实状态。

### 二、为什么上一次修复没有生效（两层，彼此独立）

**L1 —— 那笔修复本身没有落地。** `gap-ac1042-enforceability-criterion-reads-wrong-store` 是 `done`、AC 全勾，但同一文件末尾的 `## Blocker` 逐字写着：

```
2026-12-21T16:55:49.185Z — worker 未落地（exited-not-landed）
未落地原因：step=doc-face-done-sync: propagateDocBranchToDevelop failed (doc→develop ff-only ∧ semantic fallback both failed)
```

盘上的生效记录仍是**原文**（实跑计数）：

- `grep -c 'git-common-dir' goals/AC-1042-*.md` = **0** —— 没有权威 store 解析，criterion 里是 `fs.readdirSync('goals')` 相对 cwd。
- `grep -c '退出条件' goals/AC-1042-*.md` = **0** —— enforcement 仍是「任何 naming AC」，不是 GOAL 正文 `## 退出条件` 点名的那些。
- 它声称新增的 `packages/quay/test/goal-ac-enforceability-criterion.test.mjs` 在盘上不存在（`ls` → No such file）。

⇒ 那一轮声称的两条修复（权威 store 解析、声明退出条件优先）在**生效记录**上一条都没有。`done` 在这里只意味着记账，不意味着缺陷已从当前源里消失。

**L2 —— 已声明的 supersession 没有镜像。** `goals/AC-1044-…md`（2026-12-21 写出，`status: achieved`）带 `supersedes: [AC-1042]`；而 `goals/AC-1042-…md` 是 `status: achieved` 且 frontmatter **没有** `superseded-by` 键。

原因在写面：supersedes 的 flip 只挂在「写 **GOAL** 且 `nextStatus === 'active'`」的 I1′ 分支（`packages/quay/src/core/goal-store.ts:1339-1351`，`flipGoal(..., {status:'superseded', supersededBy:[id]})`），既有测试也只覆盖 GOAL（`packages/quay/test/goal-store.test.mjs:199-244`）。criterion 记录（`isGoalRecord=false`）写 `supersedes` 时那段永不执行，`supersedes` 只作为 AC-1044 自己的 frontmatter 字段被存下。

⇒ **「已声明被替代」与「仍在生效」在记录上同形**（硬规则 3b）：driver 继续把 AC-1042 当作 in-force 的 achieved 判据每轮评估、每轮红。本轮证据：`.quay/goal-round.jsonl` 的 `2026-12-24T14:41:34` round 里 `{"ac":"AC-1042","goal":"GOAL-926","state":"launched","pid":3087186}` —— 就是本派发。

### 三、为什么执行者不能自行闭合

- **把红改绿** ⇒ 只能让 GOAL-927 拥有 active/achieved AC。唯一非人工路径是 T0 `gap-branch-model-acceptance-carrier`（`ready`，`goal_ac: AC-1052`）落地 ⇒ `scripts/analysis/goal927-branch-model-acceptance.mjs` 存在 ⇒ AC-1052 可被既有 goal-driver 评估并激活。⛔ 执行者不得直接把 AC-1052..AC-1056 翻 `active`（GOAL-927 正文禁止「强制激活 / 伪造恒红恒绿 stub」），也不得把 GOAL-927 回退 `draft`（违背 2026-12-24 的激活授权）。
- **retire 掉 AC-1042 这条记录** ⇒ AC-1044 自己的 origin 逐字写明「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a **human decision** and this writes nothing to it」。执行者用一次记账翻转替人做这个裁定，正是「不自行 loosening / 不翻状态让红消失」禁止的形状。
- **把 2026-12-21 的修复原样搬回来** ⇒ 执行者可做，但它**不会**让本轮变绿：收窄后的谓词下 GOAL-927 声明的 AC-1052..AC-1056 仍全 draft，同一 store 实跑仍 exit 1。它修的是「这条记录作为守卫的可信度」，不是 GOAL-927 的状态。

⇒ 本轮红是**执行者无法改变的测量**：它由 GOAL-927 的当前状态与一条人保留的决定共同决定。故立为 `needs-human`。

<!-- dedup-ref -->
机制去重：没有 in-flight（todo/ready/needs-human）任务以顶层 `goal_ac: AC-1042` 承接本判据（`grep -rn '^goal_ac: AC-1042' tasks/` 唯一命中为 `done` 的 `gap-ac1042-enforceability-criterion-reads-wrong-store`；它是「上一次修复没生效」的证据，见上文 L1，按规则另立而非重复）。相邻但机制不同：`gap-ac1044-goal927-draft-acs-activation-conflict`（needs-human，`goal_ac: AC-1044`，裁定 AC-1044 的 active/achieved 谓词与 AC-217 的「≥1 条 AC 记录」谓词谁为准、GOAL-927 如何处置）、`gap-branch-model-acceptance-carrier`（ready，T0，造 GOAL-927 的验收载体）。本任务不改它们范围，也不替它们裁定。

## AC

- [ ] 人的书面裁定已写进本任务并绑定本轮读数（`EXIT=1` / `GOAL-927: 0 of 5` / `store=/data/home/yale/work/quay`），二选一：**①retire** —— AC-1042 记录写为 `status: superseded` + `superseded-by: [AC-1044]` + 书面理由（引用 AC-1044 的 origin 与本任务 L1/L2）；**②keep** —— AC-1042 继续生效，把 2026-12-21 未落地的修复重新落到该记录上（权威 store 解析 + `## 退出条件` 声明集），其绿红继续交由 GOAL-927 的真实落地决定。该行只能由人 yale 写入（待外部）。
- [ ] 裁定后在生效记录上对账，`mcp__plugin_quay_quay__goal_get AC-1042` 的返回逐项符合：retire ⇒ `status: superseded` 且 `supersededBy: ["AC-1044"]`；keep ⇒ `status: achieved` 且 criterion 正文含 `git-common-dir` 解析与 `## 退出条件` 声明集（`git show develop:goals/AC-1042-*.md | grep -c 'git-common-dir'` ≥ 1）。命令、退出码、返回字段原文贴进记录（待外部）。
- [ ] criterion 级 `supersedes` 不再「无声无效」：`packages/quay/test/goal-store.test.mjs` 新增一条用例钉住裁定选定的语义（retire ⇒ 写 criterion `{supersedes:[旧AC]}` 后旧 AC 记录被镜像成 `superseded` + `superseded-by`；keep ⇒ 该写法在写面得到可归因拒绝或显式事件，⛔ 不是静默无效果），并带**取假控制**：同一 fixture 里一条未被 supersede 的 AC 记录保持原 status（连带翻转为 0）。`node --test packages/quay/test/goal-store.test.mjs` exit 0。
- [ ] `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1042-criterion-record-stale-and-supersession-unmirrored.md` exit 0，且 `quay task check gap-ac1042-criterion-record-stale-and-supersession-unmirrored --json` 的 `missing` 为 `[]`。

## DoD

- 人的裁定以记录形式存在于本任务（⛔ 不是「继续观察」），引用真实读数，并明确 AC-1042 的终态是 `superseded` 还是继续生效。
- 该终态在**生效记录**上可被下一轮独立读到：retire ⇒ `goals/AC-1042-*.md` frontmatter 逐字含 `status: superseded` 与 `superseded-by`，且后续 goal-round 不再为 AC-1042 产生 `state: launched` 派发；keep ⇒ 记录里的 criterion 已是权威 store + 声明集版本，`quay goal gate AC-1042 --json` 的 `evaluationRoot` 与 store 根一致（⛔ 不再读 goal worktree 快照）。
- criterion 级 supersedes 的静默无效已被机械钉住，并在 `scripts/test.sh` 的对应泳道实跑过（贴命令 + exit 0 + 正/负两臂读数），不以「文件存在」代替实跑。
- ⛔ 不以强制激活 AC-1052..AC-1056、回退 GOAL-927、或擅自改写 AC-1042 criterion 文本（keep 分支除外，且须与该笔未落地修复的来源一致并注明）来冒充闭合；⛔ 不以 T0 的 `done` 代替本裁定。

## Touches

- tasks/gap-ac1042-criterion-record-stale-and-supersession-unmirrored.md
- packages/quay/src/core/goal-store.ts
- packages/quay/test/goal-store.test.mjs
- packages/quay/test/goal-ac-enforceability-criterion.test.mjs
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
