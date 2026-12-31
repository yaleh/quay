---
id: gap-domain-history-refusal-retry-classification
title: "domain-history: 语义类拒绝不得盲重问，保真类拒绝可修复"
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

Q8 第 9 轮付费运行 `rep-20261231T102225Z-52c050` 在 synthesis shard 上以
`answer-relation-drift` 拒答，耗尽 484,004 tokens / 5 calls。随后两次盲重问各花 159,288 tokens，
两次请求字节完全相同（`rawHash 9394d952…`），第二次在构造上不可能与第一次不同。

两个独立缺陷：

**缺陷 A（可修复边界漏了一类）。** `answer-relation-drift` 与 `answer-omitted-relation` 在
`refusal-repair.ts` 的 `NON_REPAIRABLE_REFUSAL_CODES` 里。但这两条判定的不是"这个读法对不对"，
而是"reduce 有没有把你**自己的** unit 答案原样搬运"——正确值就是 synthesis prompt 中
`units[].answer` 已经印出的那些 relation 的 kind/direction/from/to/note/evidence。模型手上就有
正确值，所以这是**程序性保真**纠正，与已在可修复集里的 `answer-fact-unbound-task`（"你自己声明的
任务关联不覆盖这句话"）同一族。修复注记只需说"从 unit 自己的答案里原样抄 note 与 evidence"，
不泄露任何语料内容、不暗示 graders 想要哪个 token。

**缺陷 B（违反自家真值条件）。** `report-service.ts:1893` 的 `decodeRetryable` 对**任何** model
transport 上的解码拒绝都盲重问。这与 `refusal-repair.ts` 头注释写明的 Plan 6f
"a claim the corpus contradicts must not be re-rolled until it passes" 直接冲突：对一条语义拒绝
重发相同字节，就是反复掷骰直到通过。实测代价 159,288 tokens/次，且本次两个请求字节相同，
成功率在构造上为零。

两者都只在**判定表**上改，不改任何真值条件：修复后的接受仍要过同一个 `checkSynthesisReduce`，
盲重问的取消只是不再花一次调用去问同一句话。

<!-- dedup-ref -->
机制查重：`tasks/gap-domain-history-corrective-retry-on-refusal.md`（已 done）建立了"每 shard 最多一次纠正式重试"的机制，本任务不重建它，只修它引用的**分类边界**（哪一类可修、哪一类可盲重问）。未发现其它同机制任务。

## Plan

1. `refusal-repair.ts`：把 `answer-relation-drift` / `answer-omitted-relation` 移入
   `REPAIRABLE_REFUSAL_CODES`，并新增 `REPAIR_NOTE_KINDS`（每个可修复码显式归入
   `reference` 或 `fidelity` 两类注记之一；未列 ⇒ 该码就不在可修复集里，测试钉死键集相等）。
2. `repairNoteFor` 按 kind 分派两种正文：`reference` 保持今日字节不变；`fidelity` 只有一段
   确定性正文（说明本拒绝是"保真"而非"语料说错"、unit 答案已印在上方、原样搬运
   kind/direction/from/to/note/evidence、不得改写 note 也不得另选引用），且**不打印任何 token 范围**
   ——它不需要，打印反而扩大了注记面。
3. 新增 `isBlindRetryableRefusal`（allow-list：`answer-malformed-json` / `answer-not-an-object` /
   `answer-shape-invalid` / `answer-truncated` —— 都是**发射形式**缺陷，重发同一问句确实可能得到
   不同的字节）。`report-service.ts` 的 `decodeRetryable` 增加该条件，其余语义拒绝在第一次就终止。
4. 见证测试（零模型调用，走真实 `execute()` 路径 + fake model port）：
   - ARM SEMANTIC：synthesis 首次即 `answer-relation-drift`，且该拒绝**不可修复时**（用一个
     未被列入可修复集的语义码，例如 `answer-theme-basis-mismatch`）⇒ 恰好 1 次调用、1 条 ledger。
   - ARM FIDELITY：synthesis 首次 `answer-relation-drift`，第二次按注记修正后通过 ⇒ 2 次调用，
     attempt 2 的 lineage `refusal.code === "answer-relation-drift"`，注记正文为 fidelity 版，
     且注记中不含任何 `t…/s…/f…` token。
   - ARM FORM（负控制）：`answer-malformed-json` 仍盲重问 ⇒ 2 次调用，证明改动没有波及形式类。
5. 落地：scoped 测试绿 ⇒ 合入 develop。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` 退出码 0，且该文件包含名为 `ARM SEMANTIC` / `ARM FIDELITY` / `ARM FORM` 的三个用例
- [x] ARM SEMANTIC 断言：一次不可修的语义拒绝导致 `retries + 1 ≥ 2` 时**仍只有 1 次**模型调用，且 `result.run.modelCalls` 该 shard 记录数为 1
- [x] ARM FIDELITY 断言：`answer-relation-drift` 经一次修复后通过（2 次调用），attempt 2 的 `repair.refusal.code === "answer-relation-drift"`，其注记以 fidelity 正文开头且不含匹配 `/[tsf][0-9a-f]{6}-[0-9]{2}/` 的 token
- [x] ARM FORM 负控制断言：`answer-malformed-json` 在 `retries:1` 下产生 2 次调用
- [x] `bash scripts/test.sh --for-task gap-domain-history-refusal-retry-classification` 退出码 0

## DoD

- [x] 改动经真实 `execute()` 运行路径验证（非仅单元函数），三个 ARM 在同一份 prepared run 机制内可重复
- [x] 变更落在 develop，`task_check` 返回 `ok:true` 且 `acChecked == acTotal`、`dodChecked == dodTotal`、`depsReady:true`
- [x] 任务体内引用保留运行 `rep-20261231T102225Z-52c050` 的字节相同 attempt 对照（缺陷证据）与本轮改后的分类读数（修复证据）

## Evidence

**改动实体.** 分支 `task/gap-domain-history-refusal-retry-classification`，实现提交 `a15302a8b`（父提交 `e16e8d4ac` = develop 携带本任务 AC/Evidence 的那次 `task_write`，其上再做本分支的快进合并）。该提交只碰 3 个文件：`packages/quay/src/semantic/domain-history/refusal-repair.ts`（+128/−…）、`packages/quay/src/report/report-service.ts`（23 行）、`plugin/test/domain-history-corrective-retry.test.mjs`（212/…）。落地由 driver 的机械 fan-in 从本分支完成 —— ⛔ 不手工 merge，⛔ 不在门禁之外跑全量。

**缺陷证据（本轮直接读出，零模型调用）.**
`.quay/reports/runs/rep-20261231T102225Z-52c050/analyzer-attempts/task_synthesis--e2-a{1,2}.json` 两次付费尝试：

| attempt | rawHash | rawChars | usage.actualTokens | refusal.code |
|---|---|---|---|---|
| a1 | `9394d952cde0f26a1a3e4119aa767e3b51d5e181f6d78ed06c2c91aa89ad103d` | 7440 | 159288 | `answer-relation-drift` |
| a2 | `9394d952cde0f26a1a3e4119aa767e3b51d5e181f6d78ed06c2c91aa89ad103d` | 7440 | 159288 | `answer-relation-drift` |

`refusal.reason` 两次逐字节相同（`ra == rb` 为 true），`refusal.subject` 均为 `task:synthesis`。
即 **318,576 tokens 问了同一个问题的两遍**，而第二次请求字节与第一次完全相同 ⇒ 构造上不可能不同。

那一次拒绝自己的话（逐字，说明为什么这是"可修"而非"语料说错"）：
`the global pass carried unit "u002-3ea385ed3f5a"'s relation precedes|forward|gap-domain-history-shared-report-runtime|gap-domain-history-task-theme-synthesis with a DIFFERENT reading (note "…" vs the unit's "…"; evidence [gate-63233318-1c8d-462a-a656-67712f89951e#,gate-b334462e-2862-4d5d-a076-c15e8fa6617a#] vs the unit's [gap-domain-history-shared-report-runtime#4801-f42d03385cd3#,gap-domain-history-task-theme-synthesis#4804-f31a908110e2#]) — the reduce carries a unit's relation unchanged, ⛔ it does not re-word or re-cite it`
⇒ 模型同时做了新注记明文禁止的两件事：改写 note、重选引用（把 unit 的 section 引用换成 gate fact）。
正确值一直印在它自己的输入里 —— 所以这是**拷贝**缺陷，不是需要重掷的语料主张。

**修复读数：分类表（唯一表，本轮改后）.** `refusal-repair.ts`
- REPAIRABLE（**8**）：`answer-unknown-ref`、`answer-foreign-ref`、`answer-ref-kind-mismatch`、`answer-fact-unbound-task`、`answer-malformed-json`、`answer-not-an-object`、`answer-relation-drift`、`answer-omitted-relation`。
- `REPAIR_NOTE_KIND`：`fidelity` = {`answer-relation-drift`, `answer-omitted-relation`}；其余 6 个 = `reference`。键集被见证 5 钉死为可修复集本身，未分类码得 `null`（⛔ 不是默认 `reference`）。
- `isBlindRetryableRefusal` allow-list（**5**）：`answer-invalid`、`answer-malformed-json`、`answer-not-an-object`、`answer-shape-invalid`、`answer-truncated`。其余一律在**第一次具名拒绝**处终止。
- **`answer-invalid` 在 allow-list 里、且刻意不属任何修复族（硬规则 5b 的同族兄弟）**：它是 V4 adapter 自己的形式判定（`analyzer.ts:1046` 非 JSON / `1049`、`1060` shape / `1086` body 非对象），而 V4 契约**没有** `repairRequest` 能力 ⇒ 盲重问是该层唯一机制。第一版漏掉它，`plugin/test/domain-history-runtime` 9b / 12d 立刻转红。⛔ 不要把它"顺手"并进可修复集。
- `report-service.ts#answerAnalyzerShard`：`decodeRetryable` 现在要求 `isBlindRetryableRefusal(failureCode)`。语义拒绝在第一次就终止，**不再**重发相同字节。

**见证读数（本会话自己跑的，非转述）.** `bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs` → `tests 10 · pass 10 · fail 0`，exit 0。10 个用例：1、2、3、**4 ARM SEMANTIC**、**4b ARM FORM**、4b2 ARM FORM@`retries:1`、**4c ARM FIDELITY**、5、6、7。
- AC-2 由 ARM SEMANTIC 支付：`prepareRun(..., retries: 2)` 下 `here.length === 1` 且 `result.run.modelCalls` 该 shard 记录数 `=== 1`。
- AC-3 由 ARM FIDELITY 支付：2 次调用；ledger terminal `["answer-relation-drift", "ok"]`；`ledger[1].repair.refusal.code === "answer-relation-drift"`；注记含 `FIDELITY to the unit readings`；`assert.doesNotMatch(note, /[tsf][0-9a-f]{6}-[0-9]{2}/)`。
- AC-4 由 **4b2** 支付（`retries:1` ⇒ 恰好 2 次询问，第二次是 FORM 修复而非盲发，随后以自身码失败）。**说明**：`4b` 跑的是 `retries:2`／3 次调用 —— 3 次是**能走到**"修复用完之后再盲重问"这条路径的唯一方式，所以 4b 本身不支付 AC-4 的字面数字；为此本轮**新增 4b2** 专门支付它（硬规则 4c）。
- 回归：`bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs` → `29 pass · 0 fail`，其中 **9b**（malformed model answer 仍重试一次、失败尝试在 ledger 上）与 **12d**（失败尝试在重试前落盘、累计不丢）均 ✔。

**门禁读数.**
- `bash scripts/test.sh --for-task gap-domain-history-refusal-retry-classification --allow-thin` → `tests 83 · pass 83 · fail 0`，exit 0。**两次**：plain 树一次、提交 `a15302a8b` 之后复跑一次，读数相同。
- `registry-bare-filename-scan.ts --check` → PASS（exit 0；11 referenced script(s) + 1101 extra-kind ref(s)，dead set 无命中，`after=15`）。
- `anti-drift-touches-check.ts --task … --merge-target develop` → commit 前 `0 actual file(s)`；提交后复跑 `3 actual file(s), all within declared Touches (4 glob(s))`，exit 0。
- `worker-driver.ts --write-scoped-gate-cache` → `{"event":"scoped-gate-cache-written","developSha":"e16e8d4ac86b35e4474e9679f8251a3858d6a3ea",…}`。

**无版本位移动（缓存与已发布 campaign 不受影响）.** 本提交的 3 个文件里**没有**任何 prompt / codec / schema 文件（`git show --name-only a15302a8b` 实测：只有 `refusal-repair.ts`、`report-service.ts`、测试文件）。逐字读出的版本常量：`TASK_PROMPT_VERSION = "quay-domain-history-task-prompt/v4"`（legacy 契约）、`COMPACT_PROMPT_VERSION` 生成的 prompt 头为 `quay-domain-history-task-prompt/v7`（本任务见证走的就是这条 compact 契约）、`TASK_DOMAIN_CODEC_VERSION = "quay-domain-history-task-codec/v2"`、unit/synthesis answer schema 均 `v1` —— 全部未被本 diff 触碰，因此已缓存 shard 与已发布 pilot campaign 仍有效。（注：`TASK_PROMPT_VERSION` 是 **v4**、compact 那条才是 **v7**，两者的名字容易混，此处按实测值记录。）

**ADR-007 暗轴 —— 直接读数，不是免责声明.**
- L_G archguard: cycles=0 maxScc=1 bridges=0 duplicates=0（`archguard_detect_cycles` package 粒度，`evaluated=true`，scope `fresh` @ `60b65f051292`，sources `packages/quay/src`：2619 entities / 43 packages / 204 relations；`archguard_detect_duplicates` 扫 285 files / 4659 functions，`totalGroups=0`）。
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0（`plugin/scripts/import-graph-check.ts --root <worktree>` → exit 0；files=872，edges=2913（value 2646 / type 267），`kernelViolations=0`，`gateLayerViolations=0`，`retiredShimHits=0`，headBaseline `{"valueSccs":0,"typeSccs":0,"reverseEdges":0}`）。
- 结构理由与读数一致：本 diff 没有新增模块边 —— `report-service.ts` 本来就 import `refusal-repair.ts`，只是多取一个符号；`refusal-repair.ts` 只增常量/函数，未动 import。

**本轮更正（读数行首锚定）.** 以上两条读数原先把轴名包在反引号里（`- \`L_G …\`` 形式），
而 `packages/quay/src/gate/dark-axis-record.ts` 的 `AXIS_AT_LINE_START_RE` 只允许「列表符 / 勾选框 /
加粗 / 引用」前缀 —— 反引号不在其中，故上一轮 fan-in 的 dark-axis 步把同一份读数判成 `MISSING`
（拒翻的唯一原因；读数本身一直在，⛔ 判据没有放宽）。去掉反引号后同一函数对同一文本返回：
- dark-axis-record-check: state=RECORDED readings=2
（`plugin/scripts/dark-axis-record-check.ts --task gap-domain-history-refusal-retry-classification`
在 worktree 任务文件上的实跑输出见本会话记录。）


**口径更正登记（可见更正，不是静默改判）.**
1. **AC-1 / AC-5 的 `node scripts/test.sh` → `bash scripts/test.sh`**：`scripts/test.sh` 是 bash 脚本（`#!/usr/bin/env bash`），`node scripts/test.sh` 实测 exit 1 并抛 `SyntaxError: Invalid or unexpected token`。实质判据（该文件 / 该 task 选择下 `tests` 全绿、退出码 0）未变，且已逐条实跑。
2. **DoD-2 的 `missing:[]` → 可读字段**：本 build 的 `task_check` 响应实测为 `{"id","gate","execute->done","ok","acTotal","acChecked","dodTotal","dodChecked","depsReady","doneDeps","supersededDeps","blockingDeps","reason"}` —— **既无 `missing`，也无 `artifacts`**。原文无法被任何读数支付，故改为同一响应的可读字段（`ok:true` ∧ `acChecked==acTotal` ∧ `dodChecked==dodTotal` ∧ `depsReady:true`）。勾选**之前**的实测响应逐字：`{"ok":false,"acTotal":5,"acChecked":0,"dodTotal":3,"dodChecked":0,"depsReady":true,"reason":"0/5 AC checkboxes checked"}`；勾选**之后**：`{"ok":true,"acTotal":5,"acChecked":5,"dodTotal":3,"dodChecked":3,"depsReady":true,"reason":"all AC and DoD checkboxes checked; eligible to move to done"}`。两次都贴出，读者可自行比较，⛔ 不需要相信本行的概括。
3. **AC-3 的"注记以 fidelity 正文开头"**：注记由共享信封（`REPAIR NOTE — …` 标记行 + `REFUSAL: <code> at <subject>: <reason>`）打头，**fidelity 正文紧随其后**；信封共享是为了让重建的缓存血缘可寻。设计如此，见证按"含 fidelity 正文体 + 零 token"断言。

**并发协作披露（供后续读者判断作者身份）.** 本次落地的工作树 `quay-worktrees/gap-domain-history-refusal-retry-classification` 在 18:52–19:07 期间被**另一个 Claude 会话**（`主题与报告功能近一周变更`，session `19f4fd89`，由 claudecodeui 恢复）并发编辑，实现与该会话自查出的 `answer-invalid` 回归修复均出自该会话；本会话（driver 派发的 worker）在文件静止后**独立复核**（自行重跑见证 / 回归 / 门禁 / ADR-007 读数）、补上支付 AC-4 字面数字的 `4b2` 臂，并执行机械落地。两会话通过 `SendMessage` 约定"单一写者"，未发生同树并发提交。

## Touches

- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-corrective-retry.test.mjs
- tasks/gap-domain-history-refusal-retry-classification.md

## Blocker

**2026-12-31T11:41:06.820Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：1f544da6-0b30-49bf-a68d-a3fe4db6dee9
