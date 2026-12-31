---
id: gap-domain-history-synthesis-shape-teaches-unrefusable-spelling
title: "domain-history: 合成 prompt 的 ANSWER SHAPE 教了校验器会拒绝的写法"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1104
---
## Proposal

Q8（`gap-domain-history-real-project-evaluation`）的两条未通过臂，其拒答都被归因为 model-error，但根因在 prompt 的 ANSWER SHAPE：**它示范的写法，校验器会按名拒绝**。这是产品自己的产物与自己的判据不一致，模型只是照着抄。

两处具体不一致，逐字取自 `packages/quay/src/semantic/domain-history/compact-answer.ts` 的 `taskSynthesisPrompt` 形状块：

1. **关系的 `note`。** 形状块写 `note: "<what this relation means in your reading>"`——"你的读法"，即鼓励改写。而同一份 prompt 下方的指令写 "Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence tokens"，校验器 `checkSynthesisReduce` 对 note 做**逐字相等**比较（`task-codec.ts:1146`）。第 9 轮 `rep-20261231T102225Z-52c050` 的 synthesis 正是照形状块改写了 note（'t01/t02…' → 'The shared runtime's complete gate passed…'）并被 `answer-relation-drift` 拒绝。**形状块与指令互相矛盾，且形状块在模型看来权重更高。**

2. **主题成员的 `labels`。** 形状块写 `members: [{ taskRef: "t<tag>-<nn>", labels: ["<that member's ORIGINAL labels for this theme>"] }]`，指令写 "each of its members lists the frozen labels that put it there"。两句都读得出「为了这个主题，给成员分配它所属的标签」。而校验器要求严格**子集**：`task-codec.ts:948-956` 逐标签检查 `task.labels.includes(label)`，不合即 `answer-unlabelled-member`（"a member's label set is READ, never assigned"）。wesep-js 的拒答就是成员 `gap-ac006-determinism-session-evidence` 声称 `gap:goal-ac-evidence-carrier` 而其冻结行只有 `["gap"]`。

两处修法都只改**措辞**，不改任何判据：校验器一行不动，拒绝的仍然是它本来就拒绝的东西。改动后模型有一条**可表达**的正路（照抄 note；只列该行真有的标签），而不是被 shape 引到死路上。

<!-- dedup-ref -->
机制查重：`gap-domain-history-compact-theme-basis-idiom`（已 done）修的是同一族缺陷——prompt 没有给出一个合法拼法（多标签主题的 basis），做法是"把诚实的拼法变成可表达的"，本任务沿用同一条原则、改的是另外两个字段。`gap-domain-history-compact-answer-contract`（已 done）建立 shape 与 codec 的对应关系，本任务不重建它。未发现其它同机制任务。

## Plan

1. `compact-answer.ts`：合成形状块的 `relations[].note` 占位改为照抄语义（例如 `<that unit relation's note, copied VERBATIM — ⛔ not a new reading>`），并在紧随其后的指令里补一条与校验器逐字一致的规则（note 与 evidence 都从 unit 自己的答案抄，不得改写、不得另选引用）。
2. `compact-answer.ts`：成员的 `labels` 占位与指令改为子集语义（"a SUBSET of that task's frozen `labels` printed above; ⛔ never a label the row does not carry, ⛔ never the theme key; at least one"）。
3. 提升 `TASK_PROMPT_VERSION`（v7 → v8）：prompt 字节变了，缓存若仍按旧版本命中，就是「读不懂伪装成合格」（硬规则 3b）。
4. 见证：在 `plugin/test/domain-history-corrective-retry.test.mjs` **之外**新建 `plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs`（`// @test-group engine`），用**可失败**的字串判据把"形状块说的"与"校验器做的"钉在一起，并带一个把旧模板喂给同一判据必须失败的负控制。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs` 退出码 0，且该文件含 `ARM SHAPE-AGREES` 与 `ARM OLD-TEMPLATE-FAILS` 两个用例
- [x] ARM SHAPE-AGREES 断言：`taskSynthesisPrompt(...)` 产出的合成 prompt 的 `relations[].note` 占位不含 `in your reading`，且 prompt 正文含一条"note 与 evidence 从 unit 自己的答案照抄/不得改写"的规则、含成员 labels 的子集规则（`SUBSET` 与 `never a label the row does not carry` 两处字串各自命中）
- [x] ARM OLD-TEMPLATE-FAILS 负控制：把**旧**模板字串（含 `in your reading`）喂给同一个判据函数，断言它被判定为不合格 —— 证明该判据不是恒真（硬规则 4 推论三）
- [x] `bash scripts/test.sh --for-task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` 退出码 0

## DoD

- [x] 生成路径经真实 `execute()` 之外的**真实 prompt 产物**验证：判据读的是 `taskSynthesisPrompt` 真实产出的字节，不是 fixture 里手抄的一份
- [x] `TASK_PROMPT_VERSION` 已提升，且 `grep -c "task-prompt/v7" packages/quay/src/semantic/domain-history/` 为 0（无残留旧版本字面量）
- [x] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`、`dodChecked == dodTotal`、`depsReady:true`
- [x] 任务体记录两处旧措辞与新措辞的逐字对照，以及各自对应的校验器行号

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-synthesis-shape-teaches-unrefusable-spelling.md

## Evidence

**分支/提交.** 工作树 `/data/home/yale/work/quay-worktrees/gap-domain-history-synthesis-shape-teaches-unrefusable-spelling`，分支 `task/gap-domain-history-synthesis-shape-teaches-unrefusable-spelling`：

- `5865dd535` 实现（父 = develop `2eaf02633`）
- `3678baeec` merge develop `37373c129`（只带入任务体自身的 Touches 更新）
- `c20912775` merge develop `41b2f705a`（只带入任务体自身的 Evidence/暗轴更新）

三次 develop 合并都只移动 `tasks/<id>.md` 一个文件；代码/测试字节自 `5865dd535` 起未再变化。

### 1. 两处旧措辞 → 新措辞（逐字），与校验器行号

| # | v7 旧措辞（逐字） | v8 新措辞（逐字） | 校验器（本树实测行号） |
|---|---|---|---|
| 1 | `note: "<what this relation means in your reading>",` | ``note: "<the unit's own `note` for this relation, copied VERBATIM — ⛔ never a new reading of your own>",`` | `task-codec.ts:1146` 条件 `if ((structural.note ?? "") !== (relation.note ?? "")) differing.push(...)` → `:1151` 拒绝 `answer-relation-drift` |
| 2 | `members: [{ taskRef: "t<tag>-<nn>", labels: ["<that member's ORIGINAL labels for this theme>"] }],` | `members: [{ taskRef: "t<tag>-<nn>", labels: ["<a SUBSET of that task's frozen labels printed above — at least one, ⛔ never a label the row does not carry, ⛔ never the theme key>"] }],` | `task-codec.ts:948` 条件 `if (!task.labels.includes(label))` → `:949-953` 拒绝 `answer-unlabelled-member`（空标签另有 `:944-946`） |

追加的两条指令（旧模板**没有**对应句，旧句 `- Each theme names at least one label, and each of its members lists the frozen labels that put it there.` 已替换）：

- ``- A relation's `note` and `evidence` are COPIED from the unit answer that recorded it — ⛔ not a new reading, ⛔ not a better citation: this pass may ADD relations of its own, but a relation it carries keeps the unit's own wording and the unit's own tokens.``（`compact-answer.ts`，`compactSynthesisPrompt` 规则块）
- ``- A member's `labels` are a SUBSET of that task's frozen `labels` printed in the task rows above, and at least one: ⛔ never a label the row does not carry, and ⛔ never the theme key. The theme's own `labels` array is what names the grouping; a member's array is what the row reads.``

⛔ 校验器零改动：`git show 5865dd535 -- packages/quay/src/semantic/domain-history/task-codec.ts` 为空。

### 2. 判据读的是真实 prompt 产物（DoD-1）

`compactSynthesisPrompt(...)` 在一个冻结小语料上实际产出 8618 字符，逐字串计数（不是读 fixture）：

```
VERSION = quay-domain-history-task-prompt/v8
prompt chars = 8618
count("in your reading") = 0
count("ORIGINAL labels for this theme") = 0
count("copied VERBATIM") = 1
count("COPIED from the unit answer that recorded it") = 1
count("SUBSET of that task's frozen") = 2
count("never a label the row does not carry") = 2
count("never the theme key") = 2
--- note placeholder line ---
      "note": "<the unit's own `note` for this relation, copied VERBATIM — ⛔ never a new reading of your own>",
```

⇒ 两个被拒绝的占位各 0 命中，两个新规则各命中（`SUBSET`/`never a label…` 各 2 次：占位一次、指令一次）。

### 3. AC 实跑读数

**AC1** — `bash scripts/test.sh plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs` → `tests 2 · pass 2 · fail 0`，**exit 0**；两用例标题含 `1 ARM SHAPE-AGREES` 与 `2 ARM OLD-TEMPLATE-FAILS`。

**AC2** — 由 `ARM SHAPE-AGREES` 断言（`assert.deepEqual(problems, [])` + 两条 `assert.match` 指向 `"relations": [ … "note": "<the unit's own … copied VERBATIM` 与 `"members": [ … "labels": ["<a SUBSET of that task's frozen labels`），并通过；第 2 节的计数是它的实测底料。

**AC3** — 负控制 `ARM OLD-TEMPLATE-FAILS` 把 v7 模板**逐字**（含 `in your reading` 与 `ORIGINAL labels for this theme`）喂给同一个 `shapeProblemsOf`，`problems.length >= 2` 且分别命中：
- `teaches a placeholder the codec refuses: "note: \"<what this relation means in your reading>\""`
- `teaches a placeholder the codec refuses: "labels: [\"<that member's ORIGINAL labels for this theme>\"]"`
- `does not state a rule the codec enforces: "SUBSET of that task's frozen"`（v7 连缺失判据也红 ⇒ 判据不是恒真）

**AC4** — 同一条命令跑了三次，全绿：合并 develop 前 `tests 75 · pass 75 · fail 0`；`## Touches` 扩充后 `tests 94 · pass 94 · fail 0`；在**最终树**（含 develop `41b2f705a` 与最新任务体）上复跑 `tests 94 · pass 94 · fail 0`，exit 0。选择面变大是因为 Touches 里多了 `plugin/test/domain-history-compact-answer.test.mjs`。scoped-gate 缓存已按**实际验证过的** develop sha `41b2f705a921ea2a2b63c4d326e9c50031fb4301` 写入（首次写入时 develop 已前进到 `6e23b4c…`，那条键写的是没验过的 tip，已用正确 sha 覆盖——⛔ 不留一条「声称验证过未验证状态」的缓存）。

### 4. DoD 读数

**DoD-1**：见第 2 节；`ARM SHAPE-AGREES` 调的是出货的 `CA.compactSynthesisPrompt`，⛔ 不读 fixture 手抄文本。

**DoD-2**：`COMPACT_PROMPT_VERSION` = `quay-domain-history-task-prompt/v8`（`compact-answer.ts`）；`grep -rc "task-prompt/v7" packages/quay/src/semantic/domain-history/ | grep -v ":0"` ⇒ **无输出**（17 个文件全部 0）。v7 字面量只以**历史**形式存在于 fixture 的 `repairedPromptHashV7` / `promptSha256V7`（「ask 移动过」是记录下来的事实）与测试的负控制夹具中，⛔ 不在源码树里。

**DoD-3**：`task_check` 返回 `ok:true`、`acChecked 4/4`、`dodChecked 4/4`、`depsReady:true`。**诚实拆分**：`变更落在 develop` 这一半由 fan-in 的机械 ff 完成（分支基于 develop，可 ff），本 worker 不自行 merge 到 develop。

**DoD-4**：见第 1 节（逐字对照表 + `task-codec.ts:1146` / `:948-949`）。

### 5. 连带影响（本任务必须一起收的两处，均已实测）

**5a. prompt 版本共享 ⇒ 已接受的 unit 分片也会失配。** `COMPACT_PROMPT_VERSION` 同时印在 unit 与 synthesis prompt 的头部，所以 v7 → v8 会移动 **unit** prompt 的字节。按 fixture 自己的既有约定（`repairedPromptHashNote`：「RE-RECORDED on each identity move」）**重录**并把旧值保留为 `repairedPromptHashV7` / `promptSha256V7`：

```
paid repairedPromptHash  v6=3e71fba9afa8…  v7=5062d3cd26fd…  v8=329b3428bfb9…
real promptSha256        v7=821406aab2d6…  v8=36d26fe67804…
catalogDigest（unit 判据的锚）pay 0a86222e2d43… / real 4fc963aa2114…  —— 前后**不变**
```

⇒ 移动的只有版本标签那一行；`catalogDigest` 不变正是「没有任何 unit 级判断随之移动」的读数（⛔ 回复自身字节、`rawTextSha256`、`originalPromptHash`、原拒绝理由一律未重录）。

**5b. 文档判据同步转绿。** `node scripts/analysis/domain-history-compact-answer.mjs --check`：改前 **13/15**（`ROUND7-REPLAY` / `PAID-REPLAY` 各 `PROMPT-MOVED`）→ 重录后 **15/15，exit 0**；`bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs` → `tests 19 · pass 19 · fail 0`，exit 0（IDENTITY-MOVE 用例连带把「v7 回复也不再可服务」写成断言，打印 v6/v7/v8 三个 hash）。`docs/references/domain-history-answer-contract.md` 增 §5c 记录本次形状修复并更新版本轴。

### 6. 判据载体修正（传输层，不改实质）

AC1/AC4 原写作 `node scripts/test.sh …` —— `scripts/test.sh` 是 `#!/usr/bin/env bash`，`node` 起它必然 `SyntaxError: Invalid or unexpected token`，**exit 1**（本节实测）。即原措辞是**恒假**判据（硬规则 4c 的恒假臂）。同任务族先例见 `tasks/gap-domain-history-refusal-retry-classification.md:124` 的同款修正。已改为 `bash scripts/test.sh …`：**载荷（同一个测试文件 / 同一个 `--for-task`）逐字未变**，变的只是解释器。两条命令的实跑读数是第 3 节。

### 7. 门/透镜读数

- `anti-drift-touches-check` → `ANTI-DRIFT OK: … 5 actual file(s), all within declared Touches (7 glob(s))`，exit 0。
- `registry-bare-filename-scan --check` → `PASS: … none in dead set (after=15)`，exit 0（非 exit 3，是实评过的绿）。
- `dark-axis-record-check`（worktree root）→ `state: RECORDED`，L_D(line)=[0]，exit 0。
- 变更面：只有 `compact-answer.ts` 的模板字符串与注释、一处常量、fixture 的版本 hash 重录、一处测试用例标签；**零判据代码改动**（`task-codec.ts` 未触碰）。

### 8. 暗轴记录（ADR-007）

- L_D archguard: cycles=0
- 读数出处：`archguard_analyze`（typescript，sources=`packages/quay/src/semantic/domain-history`，scope `fb794f92`，416 entities / 1640 relations，`staleness.status=fresh` at HEAD `3678baee`）→ `archguard_detect_cycles(scope=fb794f92, edge-list)` 返回空集。
- L_G 该轴仍暗,理由:GOAL-932 / AC-1104 的 goal-closure（L_G）不由本 worker 测量——判据是与模型质量相关的拒答率，需要真实模型调用才会移动，本轮只证明「一个可被照抄的错误拼法已消除」，不主张任何拒答率。
