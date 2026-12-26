---
id: gap-ac1044-goal927-draft-acs-activation-conflict
title: AC-1044 判据今天红在 GOAL-927（5 条 AC 全 draft）：与 GOAL-927 已授权的 draft-first
  激活模型直接冲突，需人裁定 A/B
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
    - gap-goal927-branch-model-acceptance-carrier
  superseded_reason: 裁定 B（keep AC-1044）：规则真实（GOAL-927 今天 0/5 exit AC
    active/achieved 是真违规），不 retire、不 re-anchor；canonical 修复 ab16807f6 由机制任务
    backport，gate 人口过滤 superseded 后红读数才可能消。AC-1052..1056 与本次采纳的
    AC-1065/1066/1068/1069/1070 激活后，AC-1044 的 B 条件才成立。承接 =
    gap-goal-supersede-mirror-and-gate-population +
    gap-goal927-branch-model-acceptance-carrier。
goal_ac: AC-1044
---
## Finding

2026-12-24 从 canonical store 实跑 AC-1044 的 criterion（原文取自 `goal_get AC-1044`，cwd=`/data/home/yale/work/quay`）：

```
GOAL-927: 0 of 5 AC(s) are active/achieved - the goal has no enforceable exit condition
EXIT=1
```

store 解析 = `/data/home/yale/work/quay/goals`（`git rev-parse --path-format=absolute --git-common-dir` ⇒ `/data/home/yale/work/quay/.git`），`activeGoals=4`。**取证根正确**：这不是 AC-1042 / AC-1043 那类「criterion 在错误的 checkout 上取数」的缺陷；红是 canonical store 的真实状态。

红的状态：GOAL-927 `status: active`（`activatedAt: 2026-12-24T08:12:32.921Z`，用户当日明确授权创建并激活），名下 AC-1052..AC-1056 五条全部 `status: draft`；其正文 `## 退出条件` 恰好点名这五条 ⇒ 该 active goal 当前 0 条 active/achieved AC。这正是 AC-1044 断言的「每个 ACTIVE goal 至少一条 active/achieved AC」的反例。

它自己的 `expect` 写着「exit 1 today, naming GOAL-926」——命名已过期（GOAL-926 的 9 条声明 AC 现已 active/achieved），但它断言的**规则**今天被正确执行：违规者是 GOAL-927。

### 为什么上一次修复没有生效

AC-1044 criterion 的收窄修复提交 `ab16807f6`（`goals: AC-1044 enforcement set = the goal body's declared exit conditions`）只存在于 `goal/GOAL-926` 分支：

```
git merge-base --is-ancestor ab16807f6 develop  → NO
git merge-base --is-ancestor ab16807f6 author   → NO
git branch -a --contains ab16807f6              → goal/GOAL-926
```

canonical store（主检出，`author`）里 AC-1044 仍是原始「任何 naming AC」规则（`git show develop:goals/AC-1044-*.md | grep -c '退出条件'` = 0），它声称新增的测试 `packages/quay/test/goal-ac1044-canonical-store.test.mjs` 在 develop / author 上都不存在。

**更关键：把上一次的修复原样搬进 canonical store 也不解决问题。** 用 `goal/GOAL-926` 版本的 criterion 对同一 store 实跑（cwd=`/data/home/yale/work/quay`，2026-12-24）：

```
GOAL-927: 0 of 5 declared exit-condition AC(s) are active/achieved (rule: enforcement set = the AC ids named in the goal body `## 退出条件`, ranges expanded)
store=/data/home/yale/work/quay activeGoals=4 declared per goal: GOAL-918=0, GOAL-920=0, GOAL-926=9, GOAL-927=5
EXIT=1
```

⇒ 上一次修的是 GOAL-926「三条元 AC 冒充 9 条声明退出条件」的实例；本次红是**另一个 goal 一被激活就带着全 draft 的退出条件**。两者不是同一实例，修法（enforcement set 收窄）不改变「draft 不算 enforceable」这层谓词，所以不覆盖后者。

### 已机械化的 AC-217 写面闸用的是更宽的谓词（决定性证据）

- `packages/quay/src/core/goal-store.ts:1249-1253`：写入 `{draft, active}` 的 GOAL 且名下 0 条 AC ⇒ 直接拒绝：`cannot write <id> as <status>: 0 AC records name it …`。谓词是「**AC 记录条数**」，⛔ 不看 AC 的 status。
- `plugin/test/goal-activation-requires-ac.test.mjs` 把这条钉成写面行为，并在取假控制 ④ 明确：「AC 的状态不参与计数（achieved 的 AC 也算「有 AC」——与读数同一条谓词，⛔ 实现不得自行收窄到「draft AC 才算」）」。
- `goals/AC-217-每个活跃-goal-至少有一条-ac-活跃目标无退出条件不可判定达成.md`（`status: achieved`，`long-term`）逐字：「`status ∈ {draft, active}` 的 GOAL 中，没有任何一条 AC 的条数 == 0」。

⇒ GOAL-927 的五条 draft AC 让它在写面**合法**激活；这不是「写面闸漏判」，而是 AC-1044 的 criterion（要求 active/achieved）比仓库已声明并测试的 AC-217 不变式（要求任意 status 的 AC 记录存在）更严。两条判据是不同谓词，选哪条为准只能是人的裁定。

### 冲突（两条人写的记录互斥）

- **AC-1044**（2026-12-21）：ACTIVE goal 必须 ≥1 **active/achieved** AC。
- **AC-217 + `goal-store.ts` 写面闸 + 其测试**（2026-09-12 起，已 achieved）：`{draft, active}` 的 GOAL 必须 ≥1 **AC 记录**，**状态不参与计数**。
- **GOAL-927**（2026-12-24，用户授权）：goal 可以先 active，其 AC-1052..AC-1056 先 draft，**不得强制激活**，等真实载体就绪后由既有 goal-driver 评估并激活。

活 goal-driver 已在跑（`.quay/goal-round.jsonl` round 42，`2026-12-24T08:32:54.938Z`，`goalCount:4`），但它**没有**把 GOAL-927 的 draft AC 翻 active：AC-1052 的 criterion 指向 `scripts/analysis/goal927-branch-model-acceptance.mjs`，该文件尚不存在，T0 `gap-branch-model-acceptance-carrier` 仍 `ready`。

### 执行者为什么不能自行闭合（逐条被规则挡住）

- 把 AC-1052..AC-1056 强制翻 `active` 让判据变绿 ⇒ GOAL-927 正文禁止「强制激活 / 伪造恒红恒绿 stub」，且 AC-1044 的指令明确禁止用改判据 / 翻状态来 pass。
- 放宽或 re-anchor AC-1044 的 criterion（例如改成 AC-217 的「≥1 条 AC 记录」谓词）⇒ 禁止执行者单方面 loosening；只有人能做 supersede / re-anchor。
- 把 GOAL-927 从 `active` 回退 `draft` ⇒ 违背用户 2026-12-24 的激活授权。
- 完成 T0 让 AC-1052 可激活 ⇒ 合法，但已由 `gap-branch-model-acceptance-carrier`（ready，`goal_ac: AC-1052`）承接；且它落地只让 AC-1052 **可**激活，不替代本裁定。

### 需要人做的二选一裁定

**A.** 承认「goal 先 active、AC 先 draft、由声明的载体就绪后激活」是允许状态 ⇒ AC-1044 的 blanket criterion 不再是仓库当前意图，须由人 **supersede 或 re-anchor**（附书面理由）。最自然的落点是与已机械化的 AC-217 谓词对齐（`{draft, active}` goal 名下 ≥1 条 **AC 记录**，状态不参与计数），仍须可证伪（例如：active goal 在声明的载体未就绪超过声明轮数 ⇒ 红；不得退化成恒绿）。

**B.** 坚持「ACTIVE goal 必须 ≥1 **active/achieved** AC」⇒ GOAL-927 必须回到 `draft`（或其 AC-1052 在此之前已 active/achieved），且必须同时改 AC-217 的谓词与 `plugin/test/goal-activation-requires-ac.test.mjs` 的取假控制 ④（把写面也收窄到 active/achieved），并给 goal 激活路径加机械门（`packages/quay/src/core/goal-store.ts` / `plugin/scripts/goal-driver.ts`）。

本任务只记录这个冲突与裁定入口，**不改任何 criterion、AC/GOAL 状态**。

<!-- dedup-ref -->
机制去重：没有 in-flight（todo/ready/needs-human）任务以顶层 `goal_ac: AC-1044` 承接本判据（`grep -rn '^goal_ac: AC-1044' tasks/` 唯一命中为 done 的 `gap-ac1044-enforceability-criterion-discharged-by-meta-acs`）。该 done 不是重复，而是「早先修复没生效」的证据，原因见 `### 为什么上一次修复没有生效`。相邻但机制不同：`gap-goal926-exit-conditions-effectiveness-prerequisite`（needs-human，GOAL-926 退出条件的有效性）、`gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo`（needs-human，哪条 AC 记录在生效）、`gap-branch-model-acceptance-carrier`（ready，T0，造 goal927 载体）——三者都不改 AC-1044 判据，也不做本裁定。

## AC

- [ ] 人的裁定（A 或 B）已写入本任务记录，并逐字绑定本轮读数 `EXIT=1` / `GOAL-927: 0 of 5` / `store=/data/home/yale/work/quay`；该行只能由人 yale 写入（待外部）。
- [ ] 裁定后的读数已记录且与裁定一致：A ⇒ `goal_get AC-1044` 返回 `status: superseded` 且 body 含书面理由（或 re-anchor 后的替代判据在「active goal 声明待就绪载体」的构造样本上 red-first 可证伪、声明存在时 exit 0，且谓词与 AC-217 的关系写明）；B ⇒ 从记录取 criterion 在 cwd=`/data/home/yale/work/quay` 实跑 exit 0，且 GOAL-927 不再是「active 且 0 条 active/achieved AC」——命令、退出码、stderr 原文贴进记录（待外部）。

## DoD

- 人的二选一裁定存在且可被下一轮独立读到：它引用本轮真实读数（`EXIT=1`、`GOAL-927: 0 of 5`、`store=/data/home/yale/work/quay`）并说明为什么选 A 或 B；不是「继续观察」。
- 裁定已在其选定的机制上生效：A ⇒ AC-1044 记录为 `superseded` + 书面理由，或 re-anchor 后的替代判据经构造样本证明可证伪（不是恒绿），并写明它与 AC-217 写面谓词的先后/宽严关系；B ⇒ canonical criterion exit 0，GOAL-927 不再是 active-with-zero-enforceable-AC（回 draft，或 AC-1052 已 active/achieved），且 AC-217 与其测试的谓词同步改写（不能只改 AC-1044 一侧）。
- ⛔ 不以 T0 `gap-branch-model-acceptance-carrier` 的完成、也不以把 GOAL-927 的 draft AC 硬翻 active 冒充闭合；本次红来自两条（实为三条）人写/已机械化记录的谓词冲突，闭合必须留下人的裁定本体。

## Touches

- tasks/gap-ac1044-goal927-draft-acs-activation-conflict.md
- goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md
- goals/GOAL-927-quay-git-分支模型闭环-初始化完成与持续执行均保证落地基线-主检出写面分离.md
- goals/AC-217-每个活跃-goal-至少有一条-ac-活跃目标无退出条件不可判定达成.md
- packages/quay/src/core/goal-store.ts
- plugin/scripts/goal-driver.ts
- plugin/test/goal-activation-requires-ac.test.mjs