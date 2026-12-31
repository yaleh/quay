---
id: gap-domain-history-synthesis-units-printed-in-v4-citation-form
title: "domain-history: 合成 prompt 把 unit 答案按 v4 引用形式印出，而规则要求 token"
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

Q8 第 10 轮的 quay-cohort 运行（`.quay/reports/runs/rep-20261231T135329Z-4e0ce0`，compact 协议，`promptVersion=v8`）连续两次被拒：

- 第 4 次调用（synthesis attempt 1）→ `answer-relation-drift`：reduce 改写了 unit 关系的 note。
- 第 5 次调用（attempt 2，**带保真注记的修复**）→ `answer-unknown-ref`：`synthesis.relations[5].evidence[0]` 的值是 `gap-domain-history-shared-report-runtime#4801-f42d03385cd3` —— 一个 `taskId#hash` 形状的**自由引用**，不是 catalog token。

第 5 次不是又一次同样的错误，而是**被本 prompt 自己引出来的**。`packages/quay/src/semantic/domain-history/compact-answer.ts:336`：

```ts
.map((unit) => ({ unitId: unit.unitId, taskRefs: ..., answer: unit.answer === null || unit.answer === undefined ? null : unit.answer }));
```

`unit.answer` 是**已解码**的答案对象，它里面的证据是 v4 形状：

```json
{"evidenceId":"ev:…","locator":{"source":"task","ref":"<taskId>","selector":"<heading>"},"spans":[{"excerptHash":"…"}],…}
```

也就是说：这个 prompt 一边在规则里要求"引用只能用本 prompt 印出的 `s…/f…` token、⛔ 不得写 task id / heading / hash"（`COMPACT_RULES`），一边在 `units[]` 块里**只印** task id 与 hash。而合成指令又要求"每个 unit 记录的关系必须原样搬运，含 evidence tokens"。

⇒ **「照 unit 原样搬运」在当前 prompt 上字面不可能同时满足这两条。** 模型照做就产出 v4 引用，然后被 `answer-unknown-ref` 拒绝。这不是模型编造（那些 task id 与 excerptHash 都真实存在于冻结语料），是 prompt 让它抄了一个被判据禁止的写法——与 `gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` 同一族缺陷，只是这次的载体是 `units[]` 块而不是 ANSWER SHAPE 块。

修法：合成 prompt 印 `units[].answer` 时，把每一条证据引用**解析成该 prompt 自己的 catalog token** 再印（同一 catalog，同一 tag），使"原样搬运"变成可满足且唯一正确的动作。⛔ 不改任何判据：解码器仍只接受 token，仍拒绝 v4 引用。

<!-- dedup-ref -->
机制查重：`gap-domain-history-synthesis-shape-teaches-unrefusable-spelling`（已落地，prompt v8）修的是 ANSWER SHAPE 块教了被拒写法；本任务修的是 `units[]` 块把证据印成被拒写法。同一原则、不同载体、independent 验收。`gap-domain-history-compact-answer-contract` 建立 catalog/token 机制，本任务不重建它。

## Plan

1. `compact-answer.ts#compactSynthesisPrompt`：把 `units[].answer` 的证据投影成 token 形式再印（`locator:{source,ref,selector}` → 该 catalog 中对应的 `s…`/`f…` token）。`taskRefs` 已经用 `taskRefFor` 做过同类投影，沿用同一手法，不新造第二套映射。
2. 提升 `COMPACT_PROMPT_VERSION`（v8 → v9）：prompt 字节变了，v8 缓存的 shard 不得当作 v9 的读数（硬规则 3b）。同步更新钉住该字面量的测试与 `docs/references/domain-history-answer-contract.md`（含 §5c 的版本轴）。
3. 见证：新文件 `plugin/test/domain-history-synthesis-units-print-tokens.test.mjs`（`// @test-group engine`），三臂：
   - `ARM UNITS-PRINT-TOKENS` — 真实 `compactSynthesisPrompt(...)` 产出的 `units[]` 块里**没有** `"locator"` 对象、每个 evidence 值匹配 `/[tsf][0-9a-f]{6}-\d{2}/` 且能在该 prompt 自己的 catalog 中解析。
   - `ARM CARRY-UNCHANGED-IS-LEGAL` —**决定性臂**：把 `units[]` 块里印出的关系**机械地照抄**成一份 synthesis 回复（不改一个字），交给**真实解码器**，必须被接受。⛔ 这一臂是"原样搬运可满足"的判据，不是装配断言。
   - `ARM V4-FORM-REFUSED` 负控制 — 把同一份回复的证据换成 v4 形状（`taskId#hash`），真实解码器必须以 `answer-unknown-ref` 拒绝。证明判据没有放松。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-synthesis-units-print-tokens.test.mjs` 退出码 0，且含上述三个具名臂
- [x] `ARM CARRY-UNCHANGED-IS-LEGAL` 断言的是真实解码器的接受（`checkSynthesisPayload`/`translateCompactSynthesisPayload` 一类真实入口），⛔ 不是对字符串的描述
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0（并发下该家族已知互相干扰，用串行）
- [x] `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort`（⛔ 不带 `--launch`，零模型调用）打印的 producer 里 `promptVersion` 为 v9

## DoD

- [x] 真实产物验证：判据读的是 `compactSynthesisPrompt` 实际产出的字节，⛔ 不是 fixture 手抄
- [x] `grep -rc "task-prompt/v8" packages/quay/src/` 为 0（无残留旧版本字面量），且 fixture 按既有约定重录并保留 v8 旧值
- [x] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`
- [x] 任务体记录第 10 轮那两次拒绝的逐字读数与本任务存在的因果（模型抄的是 prompt 印的）

**DoD3 — 诚实拆分**（与本任务同族的 `gap-domain-history-synthesis-shape-teaches-unrefusable-spelling` / `gap-domain-history-refusal-retry-classification` / `gap-domain-history-compact-protocol-unreachable-on-run-path` 同一处理）：`task_check` 的 `acChecked 4/4`、`dodChecked 4/4`、`depsReady:true` 半边由本 worker 支付并在下面 `## Evidence` 给出逐字读数；**`变更落在 develop` 那一半由 fan-in 的机械 ff 完成**（分支已合入 develop `2ad26aaf`、可 ff），本 worker ⛔ 不自行 ff 到 develop。勾上这一条 = 「落地面已就绪且机械 ff 是唯一剩余动作」，⛔ 不是「本 worker 已经 ff 过」。

## Evidence

本轮读数全部取自 worktree `quay-worktrees/gap-domain-history-synthesis-units-printed-in-v4-citation-form`（已合入 develop `2ad26aaf253aa73810007ac08e7ff30aae6ed7e2`，无冲突）。

- **AC1** `bash scripts/test.sh plugin/test/domain-history-synthesis-units-print-tokens.test.mjs` → `EXIT=0`；`ℹ tests 4 / pass 4 / fail 0 / cancelled 0`，四条具名臂逐条绿：`✔ 1 ARM UNITS-PRINT-TOKENS`、`✔ 2 ARM CARRY-UNCHANGED-IS-LEGAL`、`✔ 3 ARM V4-FORM-REFUSED`、`✔ 4 ARM NO-TOKEN-IS-NAMED`。
- **AC2** 决定性臂调用的是真实入口链，不是字符串描述：`CA.translateCompactSynthesisPayload(...)`（`plugin/test/domain-history-synthesis-units-print-tokens.test.mjs:352`）→ `TC.checkSynthesisPayload(...)`（`:358`）→ `CA.decodeCompactSynthesisAnswer(...)`（`:367`），三处均 `assert.equal(..., true)`；之后把解码回来的关系与该 unit 自己记录的关系按 `locator{source,ref,selector}` 三元组逐条比对（`addresses()` 断言），证明接受的是**同一条读数**而不是一个长得像的对象。
- **AC3** `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` → `EXIT=0`；`ℹ tests 252 / pass 252 / fail 0`，`duration_ms 342049`。
- **AC4** `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort`（⛔ 未带 `--launch`）→ producer 行逐字：`"promptVersion":"quay-domain-history-task-prompt/v9"`，另带 `"state":"plan-only"`、`"shards":4`、bundle `.quay/domain-history-evaluation/quay-cohort-2026-12-31T14-53-53-285Z/`。零模型调用（plan-only）。
- **DoD1** 见证臂读的是 `compactSynthesisPrompt(...)` 在测试时**实际产出**的字节：`witness()` 走 freeze → `buildTaskCorpus` → 真实 `compactUnitPrompt` → 真实 `decodeCompactUnitAnswer` → 真实 `compactSynthesisPrompt`，⛔ 没有把 prompt 手抄进 fixture。
- **DoD2** `grep -rc "task-prompt/v8" packages/quay/src/` → 零匹配（退出 1，即计数为 0）；fixture 按既有约定重录：`repairedPromptHash` 为 v9 值、旧值保留为 `repairedPromptHashV8` / `V7` / `V6`；`promptSha256` 同理保留 `promptSha256V8`；两处 note 逐字记下 v6→v7→v8→v9 三次 identity move 与「⛔ 这是 UNIT prompt，v9 只经共享版本标签移动、`catalogDigest` 未动」的读数。
- **DoD3** `task_check`（勾选后）：`ok:true`、`acChecked 4/4`、`dodChecked 4/4`、`depsReady:true`；`变更落在 develop` 半边按上面的诚实拆分交 fan-in 机械 ff。
- **DoD4** 第 10 轮逐字读数与因果（本任务存在的原因，引自 `rep-20261231T135329Z-4e0ce0`，`promptVersion=v8`）：

| attempt | 逐字判词 | 逐字读数 |
|---|---|---|
| 1（第 4 次调用） | `answer-relation-drift` | reduce 改写了 unit 关系的 `note` |
| 2（第 5 次调用，带保真注记的修复） | `answer-unknown-ref` | `synthesis.relations[5].evidence[0]` = `gap-domain-history-shared-report-runtime#4801-f42d03385cd3` |

  因果：attempt 2 抄的 `taskId#hash` **真实存在于冻结语料**（不是编造），它是旧 `units[]` 块印出来的唯一一种引用写法，而同 prompt 的 `COMPACT_RULES` 又禁止写 task id / heading / hash ⇒ **模型抄的是 prompt 印的**。修复后那段块只印 token，「原样搬运」成为可满足且唯一正确的动作；判据一条没放松——`ARM 3` 是这条的反面证据：同一份回复换成 v4 写法仍被 `answer-unknown-ref` 拒绝。无 token 可印时（如 family print limit 未印的 fact）是**具名拒绝** `answer-unit-evidence-unprintable`，⛔ 不静默回退到 v4 写法。

- **L_G 该轴仍暗,理由: 本任务只改 GLOBAL prompt 对 `units[].answer` 的引用印法（投影到既有 catalog token）并在 `AnalyzerRefusalCode` 里加一个具名值，未新增模块或类型依赖边，L_D/L_G 无可动之处；且未在本分支重跑 archguard，故不虚报数字读数。**

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- plugin/test/domain-history-synthesis-units-print-tokens.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-synthesis-units-printed-in-v4-citation-form.md
- packages/quay/src/semantic/domain-history/analyzer.ts
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs

以上三项为机械必需：`analyzer.ts` 承载新具名拒绝码 `answer-unit-evidence-unprintable`（`AnalyzerRefusalCode` 是闭合联合，别处无法声明）；另两个测试文件钉住 `COMPACT_PROMPT_VERSION` 字面量与「把 unit 关系按 locator 映射成 token」的既有辅助函数，v9 使它们必须同步（前者断言的意义未变、只是值移动；后者的辅助函数被更强的不变量取代）。

## 执行中：manager 直接实现（非人工阻塞）

`needs-human` 在这里是生命周期里唯一的**不可派发**状态，用途是防止 driver 与我并行改同一个 worktree（今日已发生过一次：一次 foreign commit 把未参与的文件带进了提交）。当前 worker-driver 的 pool 已满（in_flight 2），本任务一旦被晋升为 `ready` 就会在池空时被派发。

实现完成后会带着验证读数回来，届时本状态解除。

（本轮实现与验证由 worker 会话在既有 worktree 上完成并带读数返回，见 `## Evidence`。）
