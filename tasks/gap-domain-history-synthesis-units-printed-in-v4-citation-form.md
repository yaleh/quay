---
id: gap-domain-history-synthesis-units-printed-in-v4-citation-form
title: "domain-history: 合成 prompt 把 unit 答案按 v4 引用形式印出，而规则要求 token"
status: needs-human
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

- [ ] `bash scripts/test.sh plugin/test/domain-history-synthesis-units-print-tokens.test.mjs` 退出码 0，且含上述三个具名臂
- [ ] `ARM CARRY-UNCHANGED-IS-LEGAL` 断言的是真实解码器的接受（`checkSynthesisPayload`/`translateCompactSynthesisPayload` 一类真实入口），⛔ 不是对字符串的描述
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0（并发下该家族已知互相干扰，用串行）
- [ ] `node scripts/analysis/domain-history-real-evaluation-produce.mjs --only quay-cohort`（⛔ 不带 `--launch`，零模型调用）打印的 producer 里 `promptVersion` 为 v9

## DoD

- [ ] 真实产物验证：判据读的是 `compactSynthesisPrompt` 实际产出的字节，⛔ 不是 fixture 手抄
- [ ] `grep -rc "task-prompt/v8" packages/quay/src/` 为 0（无残留旧版本字面量），且 fixture 按既有约定重录并保留 v8 旧值
- [ ] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`
- [ ] 任务体记录第 10 轮那两次拒绝的逐字读数与本任务存在的因果（模型抄的是 prompt 印的）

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
