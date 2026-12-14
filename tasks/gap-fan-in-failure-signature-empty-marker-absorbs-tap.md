---
id: gap-fan-in-failure-signature-empty-marker-absorbs-tap
title: fan-in 失败签名：空 marker 对 TAP 盲 + marker/TAP 文本不同源 ⇒ 同一红点被误判 changed-assertion
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

2026-12-14 本地 22:58–23:32，claudecodeui 工作区连续 6 轮机械 fan-in 全红，跨 3 个任务（THSR-005、gap-ac172-fixture-workspace-missing-dir-hides-project-row、gap-agy-edit-replacement-containment）。每轮 suite 的唯一红都是 develop 自带的 `server/shared/tests/architecture-ratchet.test.ts`（`ChatMessagesPane.tsx` 855 行 vs 基线 853，源于 edaad06d3 改文件未重录 census），而每轮 baseline-red 读数逐字同形：`{"verdict":"hard-red","hardReason":"changed-assertion","added":0,"changed":1}` —— 把「同一个红点」判成「任务改了断言」，归因错、整轮作废。

根因（代码级已核，并用合成日志在本地复现）：
1. `plugin/scripts/worker-fan-in.ts` 的 `__PERFILE__` marker 分支只在 `SIG_ASSERTION_LOOKAHEAD = 8`（:1510）行内找 `AssertionError`；取不到就把空串当签名 push（:1613-1622）。
2. 真实 reporter 的 `__PERFILE__` 行只带 `file` / `passed`，不带失败文本（`measure-suite-reporter.mjs:313`、`suite-scheduler.ts:458`）⇒ 空签名在任何日志形态下都可能被造出来。
3. `:1659-1665` 的「吸收」只丢弃**带 spec（`test at` + `✖`）签名的文件**上的空 marker；TAP（`not ok - <file>: …`）签名不置 `fromSpec` ⇒ 同一文件既有 TAP 文本签名又有空 marker 时，空 marker 存活。
4. marker 分支用 `SIG_ASSERTION_RE` 剥掉 `AssertionError [ERR_ASSERTION]: ` 前缀，TAP 分支把整段原文当 text ⇒ 同一断言在两条解析路径上**永不逐字相等**。
5. `compareFailureSignatures`（:1697）拿 baseline 非空文本对 task 空文本，落 `changed-assertion`（:1720）。

本地复现（40 行间距足够，与生产日志的 ~950 行无关）：合成 task 日志 = `__PERFILE__ duration_ms=… <file> passed=false` + 40 行填充 + `not ok - <file>: AssertionError [ERR_ASSERTION]: ratchet: …`；`parseFailureSignatures(log, root)` 返回两条签名（`text:""` 与带前缀全文），`compareFailureSignatures` 返回 `{"kind":"hard-red","reason":"changed-assertion","added":[],"changed":[{"taskText":""}, …]}` —— 与生产读数逐字同形。

关键结论：**只把 lookahead 的回退方向改成 TAP 不能修好**（第 4 条不修，换方向只是把不等号反过来）。下面三条修法必须同属一个 Contract。

### 修法（RIGHT-IF / WRONG-IF）

RIGHT-IF（三条同时成立）：
1. 同一文件存在**任何**文本签名（spec 或 TAP）时，该文件的空 marker 被吸收；不存在任何文本签名时，空 marker **保留**（它是该红点唯一的身份，删掉等于把真红读成绿）。
2. marker 与 TAP 对同一断言产出**逐字相同**的 text（统一归一 `AssertionError [ERR_ASSERTION]: ` 前缀，其余原样）。
3. 失败 token 由 reporter 侧携带（两个发射点同源写出稳定字段，或另写 sidecar），解析器**优先**读它，日志文本解析降为 fallback —— 「读不懂断言」不再与「断言变了」同形（硬规则 3b）。

WRONG-IF（两条已知错法）：
- 无条件丢弃空 marker ⇒ 只有 `__PERFILE__`、没有文本签名行的红会被静默丢掉 ⇒ baseline 等价判定由 hard-red 变 exempt ⇒ 放行真红。必须有负控 AC。
- 只在比较侧把空文本当通配 ⇒ 「任务侧读不出断言」与「断言确实变了」永久不可区分，缺陷只被掩盖不被修。

<!-- dedup-ref -->
相关但机制不同的已 done 任务：`gap-fan-in-baseline-comparison-blind-to-spec-reporter-misparks-develop-wide-red`（spec reporter 盲区）、`gap-fanin-rerun-attribution-blind-to-spec-reporter`（rerun 归因）、`gap-baseline-red-breaker-cannot-distinguish-reanchor`（断路器）、`gap-develop-red-set-writer`（载体写者）、`gap-instrument-decay-baseline-red-exempt-unadjudicated`。本条是 **marker 空签名吸收泛化 + 双路径文本归一 + 失败 token 前移到 reporter**，上述均不覆盖。

## Contract

```
measure failure_sig_task = `node --experimental-strip-types plugin/scripts/worker-fan-in-signature-probe.ts <log>` 输出的 signatures 条数与每条 text 字段
measure perfile_failure_field = `grep -c 'failure=' <suite log>` 的条数，失败文件与成功文件两向各读一次
band perfile_failure_field = 失败文件 ≥1 且成功文件 =0（本任务只判这两个方向的差，没有噪声带）
invariant 同一红点：marker 与 TAP 两条解析路径对同一断言必须产出逐字相同的 text；空 marker 只在同文件无任何文本签名时保留
invoke `bash scripts/test.sh --for-task gap-fan-in-failure-signature-empty-marker-absorbs-tap --allow-thin`
control 无条件丢弃空 marker 会让「只有 __PERFILE__ 的 develop 红」变成 exempt —— AC2 必须仍判 task-introduced-red
resume 吸收泛化 / 文本归一 / reporter token 前移 三处，任一处落地即提交，其余两处留可续说明
```

## AC

- [ ] AC1（吸收泛化，正臂）：合成日志（`__PERFILE__ … passed=false` 之后 40 行才出现 `not ok - <file>: AssertionError [ERR_ASSERTION]: X`）经 `parseFailureSignatures` 只产出**一条**该文件签名且 `text` 非空，`failure_sig_task` 计数 = 1。判据：`node --test plugin/test/worker-fan-in-baseline-red.test.mjs` 中该用例 pass；同一日志在当前实现上产出两条（其中一条 `text:""`），须先红后绿。
- [ ] AC2（负控：红不得被吞）：同一文件**只有** `__PERFILE__ … passed=false`、没有任何文本签名行的日志，`parseFailureSignatures` 仍返回该文件签名，且 `compareFailureSignatures(task, [])` 仍为 `{"kind":"hard-red","reason":"task-introduced-red"}`（⛔ 不是 exempt）。判据：同一测试文件内该用例 pass，贴出 `kind`/`reason` 逐字。
- [ ] AC3（文本归一）：同一断言分别以「marker 窗口内命中」和「TAP 行」两种形态解析，两条 `text` 严格相等（`AssertionError [ERR_ASSERTION]: X` 与 `X` 归一为同一串），且 `compareFailureSignatures` 判 `exempt`。判据：测试用例断言两串 `===` 并贴出两串逐字。
- [ ] AC4（token 前移，结构）：两个发射点（`measure-suite-reporter.mjs` 与 `suite-scheduler.ts`）对**失败文件**的 `__PERFILE__` 行携带稳定失败字段（或同源写出 sidecar），成功文件**不带**该字段（不伪造空值），按 `perfile_failure_field` 两向读取差值。判据：`grep -c` 两处失败字段名命中 = 2（贴出前 3 条实际内容），且 `plugin/test/measure-suite-reporter.test.mjs` 与 `plugin/test/suite-scheduler.test.mjs` 的失败/成功两臂均 pass。
- [ ] AC5（解析器优先读 token）：携带 token、但 TAP 行在 1000 行外的合成日志，`parseFailureSignatures` 仍返回带文本的签名；无 token 时行为与 AC1/AC3 一致（fallback 生效）。判据：`node --test plugin/test/worker-fan-in-baseline-red.test.mjs` 这两臂 pass。
- [ ] AC6（回归）：`bash scripts/test.sh --for-task gap-fan-in-failure-signature-empty-marker-absorbs-tap --allow-thin` rc=0，且 worker-fan-in-baseline-red 测试文件 `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail` 三行。

## DoD

- 六条 AC 全绿，改动经 `scripts/test.sh` 相关泳道通过并合入 develop。
- **生产载体读数（不是 fixture）**：落地后的一次真实 suite 运行（`bash scripts/test.sh` 或任一 `.quay/*suite*.log`）中，按 `perfile_failure_field` 读失败文件带字段、成功文件不带——两向都贴 `grep -c` 读数与命中行。
- `.quay/fan-in-step-trace.jsonl` 此后出现的 baseline-red 行，其 `changed[]` 不再出现 `taskText` 为空串的记录（贴条数；若该窗口确实没有 baseline-red 行，写明「本窗口无 red 轮，读数缺席」，⛔ 不编 0）。
- ⛔ 不改动 `__PERFILE__` 既有的 `duration_ms` / `cpu_ms` / `mem_peak_kb` / `end_ms` 契约字段语义；不手改 `tasks/*.md`。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/measure-suite-reporter.mjs
- plugin/scripts/suite-scheduler.ts
- plugin/scripts/worker-fan-in-signature-probe.ts
- plugin/test/worker-fan-in-baseline-red.test.mjs
- plugin/test/measure-suite-reporter.test.mjs
- plugin/test/suite-scheduler.test.mjs
- tasks/gap-fan-in-failure-signature-empty-marker-absorbs-tap.md