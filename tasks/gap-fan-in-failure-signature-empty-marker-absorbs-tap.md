---
id: gap-fan-in-failure-signature-empty-marker-absorbs-tap
title: fan-in 失败签名：空 marker 对 TAP 盲 + marker/TAP 文本不同源 ⇒ 同一红点被误判 changed-assertion
status: ready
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
measure failure_sig_task = `node --test plugin/test/worker-fan-in-baseline-red.test.mjs` 的 `# pass` / `# fail` 与 AC1–AC5 各用例的 pass 状态
measure perfile_failure_field = `grep -c 'failure=' <suite log>` 的条数，失败文件与成功文件两向各读一次
band perfile_failure_field = 失败文件 ≥1 且成功文件 =0（本任务只判这两个方向的差，没有噪声带）
invariant 同一红点：marker 与 TAP 两条解析路径对同一断言必须产出逐字相同的 text；空 marker 只在同文件无任何文本签名时保留
invoke `bash scripts/test.sh --for-task gap-fan-in-failure-signature-empty-marker-absorbs-tap --allow-thin`
control 无条件丢弃空 marker 会让「只有 __PERFILE__ 的 develop 红」变成 exempt —— AC2 必须仍判 task-introduced-red
resume 吸收泛化 / 文本归一 / reporter token 前移 三处，任一处落地即提交，其余两处留可续说明
```

## AC

- [x] AC1（吸收泛化，正臂）：合成日志（`__PERFILE__ … passed=false` 之后 40 行才出现 `not ok - <file>: AssertionError [ERR_ASSERTION]: X`）经 `parseFailureSignatures` 只产出**一条**该文件签名且 `text` 非空，`failure_sig_task` 中该用例 pass。判据：`node --test plugin/test/worker-fan-in-baseline-red.test.mjs`；同一日志在当前实现上产出两条（其中一条 `text:""`），须先红后绿。
- [x] AC2（负控：红不得被吞）：同一文件**只有** `__PERFILE__ … passed=false`、没有任何文本签名行的日志，`parseFailureSignatures` 仍返回该文件签名，且 `compareFailureSignatures(task, [])` 仍为 `{"kind":"hard-red","reason":"task-introduced-red"}`（⛔ 不是 exempt）。判据：同一测试文件内该用例 pass，贴出 `kind`/`reason` 逐字。
- [x] AC3（文本归一）：同一断言分别以「marker 窗口内命中」和「TAP 行」两种形态解析，两条 `text` 严格相等（`AssertionError [ERR_ASSERTION]: X` 与 `X` 归一为同一串），且 `compareFailureSignatures` 判 `exempt`。判据：测试用例断言两串 `===` 并贴出两串逐字。
- [x] AC4（token 前移，结构）：两个发射点（`measure-suite-reporter.mjs` 与 `suite-scheduler.ts`）对**失败文件**的 `__PERFILE__` 行携带稳定失败字段（或同源写出 sidecar），成功文件**不带**该字段（不伪造空值），按 `perfile_failure_field` 两向读取差值。判据：`grep -c` 两处失败字段名命中 = 2（贴出前 3 条实际内容），且 `plugin/test/measure-suite-reporter.test.mjs` 与 `plugin/test/suite-scheduler.test.mjs` 的失败/成功两臂均 pass。
- [x] AC5（解析器优先读 token）：携带 token、但 TAP 行在 1000 行外的合成日志，`parseFailureSignatures` 仍返回带文本的签名；无 token 时行为与 AC1/AC3 一致（fallback 生效）。判据：`node --test plugin/test/worker-fan-in-baseline-red.test.mjs` 这两臂 pass。
- [x] AC6（回归）：`bash scripts/test.sh --for-task gap-fan-in-failure-signature-empty-marker-absorbs-tap --allow-thin` rc=0，且 worker-fan-in-baseline-red 测试文件 `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail` 三行。

## DoD

- 六条 AC 全绿，改动经 `scripts/test.sh` 相关泳道通过并合入 develop。
- **生产载体读数（不是 fixture）**：落地后的一次真实 suite 运行（`bash scripts/test.sh` 或任一 `.quay/*suite*.log`）中，按 `perfile_failure_field` 读失败文件带字段、成功文件不带——两向都贴 `grep -c` 读数与命中行。
- `.quay/fan-in-step-trace.jsonl` 此后出现的 baseline-red 行，其 `changed[]` 不再出现 `taskText` 为空串的记录（贴条数；若该窗口确实没有 baseline-red 行，写明「本窗口无 red 轮，读数缺席」，⛔ 不编 0）。
- ⛔ 不改动 `__PERFILE__` 既有的 `duration_ms` / `cpu_ms` / `mem_peak_kb` / `end_ms` 契约字段语义；不手改 `tasks/*.md`。

## Evidence

AC1–AC6 逐条读数（本 worktree，commit b9c964ecd + `git merge develop` 之后）。全部由
`node --experimental-strip-types` 直接 import 被测函数 / 真实 runner 运行取得，⛔ 不是转述。

- AC1（先红后绿）：改前同一份合成日志（`__PERFILE__ … passed=false` + 40 行填充 + `not ok - <file>: AssertionError [ERR_ASSERTION]: …`）⇒ `[{"file":"plugin/test/ratchet.test.mjs","text":""},{"file":"plugin/test/ratchet.test.mjs","text":"AssertionError [ERR_ASSERTION]: ratchet: ChatMessagesPane 855 > 853"}]`（两条，其中一条空串 —— 与生产读数的成因逐字同形）。改后 ⇒ `{"evaluated":true,"signatures":[{"file":"plugin/test/ratchet.test.mjs","text":"ratchet: ChatMessagesPane 855 > 853"}]}`（**一条**，text 非空）。用例 `AC1 (absorption generalization, positive arm)` pass。
- AC2（负控）：marker-only 日志 ⇒ `{"evaluated":true,"signatures":[{"file":"plugin/test/only-marker.test.mjs","text":""}]}`；`compareFailureSignatures(task, [])` = `{"kind":"hard-red","reason":"task-introduced-red","added":[{"file":"plugin/test/only-marker.test.mjs","text":""}],"changed":[]}`（⛔ 不是 exempt）。
- AC3（文本归一）：marker 窗口内命中与 TAP 行两条路径的 text 逐字为 `"ratchet: ChatMessagesPane 855 > 853"` 与 `"ratchet: ChatMessagesPane 855 > 853"`，`strictEqual=true`；verdict = `{"kind":"exempt","unchanged":1,...}`。
- AC4（token 前移，两个发射点）：sidecar 形态 `__PERFILE_FAILURE__ <path> failure=<token>`（成功文件不写、无 token 不写空值）。真实运行两向 `grep -c` 读数：production scheduler 真跑一份 `suite.log` ⇒ 失败文件 `grep -c 'bad\.test\.mjs.*failure='` = **1**、成功文件 `grep -c 'ok\.test\.mjs.*failure='` = **0**；reporter legacy/LPT 路径（`node --test --test-reporter=…`）真跑 ⇒ **1** / **0**。命中行逐字（该日志全部命中，共 1 条）：`__PERFILE_FAILURE__ /tmp/ac-sig-reallog/bad.test.mjs failure=ratchet: ChatMessagesPane 855 > 853`。源侧：`grep -cn 'perFileFailureLine' plugin/scripts/measure-suite-reporter.mjs plugin/scripts/suite-scheduler.ts` = 2 / 2（两个发射点各 1 处引用同一个 helper，⛔ 无第二份实现）。两臂测试 `AC4 — a real reporter run carries …` 与 `AC4 — the unified scheduler writes the failure sidecar …` 均 pass。
- AC5（优先读 token）：带 token、TAP 行在 1000 行外 ⇒ `{"evaluated":true,"signatures":[{"file":"plugin/test/ratchet.test.mjs","text":"cannot open fixture .quay/fixture.json"},{"file":"plugin/test/ratchet.test.mjs","text":"late detail"}]}`（token 被读成签名）；去掉 token ⇒ `[{"file":"plugin/test/ratchet.test.mjs","text":"late detail"}]`（AC1 的 fallback 仍然成立）。
- AC6（回归）：`bash scripts/test.sh --for-task gap-fan-in-failure-signature-empty-marker-absorbs-tap --allow-thin` **rc=0**，汇总 `ℹ tests 88` / `ℹ pass 88` / `ℹ fail 0`（cancelled 0 / skipped 0）；同一 runner 内 worker-fan-in-baseline-red.test.mjs 自身 `# tests 37` / `# pass 37` / `# fail 0`。

### ADR-007 暗轴读数

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 files=687 edges=2084 kernelViolations=0 gateLayerViolations=0 (evaluated=true)
  命令：`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`（本任务 worktree，develop 已并入）。
  本任务只新增 `worker-fan-in.ts` → `measure-suite-reporter.mjs` 一条边（后者只 import node 内建 ⇒ 结构上不成环）；L_G 方向无新增包、无重复抽象：三个新 helper 都住在既有单例模块 `measure-suite-reporter.mjs` 里，两个发射点共用同一份（⛔ 没有第二个实现）。

### DoD 生产载体读数（如实区分「已测」与「缺席」）

- 真实 suite 载体（`.quay/*suite*.log`）：最近一份真实 fan-in suite 日志（`gap-ci-unevaluable-guarders-input-or-exemption` 轮，122 条 `^__PERFILE__`、0 个 `passed=false` 文件）是**落地前**代码产生 ⇒ `grep -c 'failure='` = 0。该方向（失败文件带字段）在本窗口的生产载体上**读数缺席**——须待落地后首轮真实红 suite 才有；⛔ 不编 0、也不拿它冒充通过。已测的两向差值见 AC4（真实 runner 运行，两个发射点各 1/0）。
- `.quay/fan-in-step-trace.jsonl` 的 baseline-red 行（`"changed"` 是**计数**字段，不是数组）：全量 343 行，其中 `"hardReason":"changed-assertion"` 9 行；本窗口（`"ts":"2026-12-1…`）89 行里 `changed-assertion` = **0 行** ⇒ 「changed[] 出现空 taskText」这一读数在本窗口**缺席**，按 DoD 原文写明，⛔ 不编 0。
- ⛔ `__PERFILE__` 既有 `duration_ms` / `cpu_ms` / `mem_peak_kb` / `end_ms` 字段语义未改（sidecar 是另一行，且刻意不是 `__PERFILE__ ` 前缀）；`tasks/*.md` 仅经 Provider ABI 写入。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/measure-suite-reporter.mjs
- plugin/scripts/suite-scheduler.ts
- plugin/test/worker-fan-in-baseline-red.test.mjs
- plugin/test/measure-suite-reporter.test.mjs
- plugin/test/suite-scheduler.test.mjs
- tasks/gap-fan-in-failure-signature-empty-marker-absorbs-tap.md

## Blocker

**2026-12-14T17:21:10.084Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-fan-in-failure-signature-empty-marker-absorbs-tap.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/checker-cost-lib.sh plugin/scripts/direct-to-develop-bypass-check.ts plugin/scripts/runner-static-gate.ts plugin/scripts/static-gate-ci-scope.txt plugin/test/direct-to-develop-bypass-check.test.mjs plugin/test/static-gate-ci-scope.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 310c39c5ebe9017a3f879f780235308653f8e7a5 observed 8198f72a2b57bb9e0467c991ff27f31bb07a3e47. The pre-landing checks verified e2178aaa2c4bb1f8c429d0d2f568625f598745c1 on base 310c39c5ebe9017a3f879f780235308653f8e7a5; develop is now 8198f72a2b57bb9e0467c991ff27f31bb07a3e47. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate e2178aaa2c4bb1f8c429d0d2f568625f598745c1 was verified on base 310c39c5ebe9017a3f879f780235308653f8e7a5; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
