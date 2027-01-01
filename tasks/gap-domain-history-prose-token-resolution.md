---
id: gap-domain-history-prose-token-resolution
title: "domain-history: 散文里的 token 也必须能解析（结构槽位已验，散文没人验）"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

对已发布报告 `rep-20270101T061738Z-852dd9`（quay-cohort，prompt v11）的独立复核采样 32 条：27 supported、**5 adverse**。其中一条是**新形态且可机械抓**：

```
rel:15623fedbdf32181 — "task tbbd11d-02 consumes … that tbbd11d-01 establishes."
tbbd11d 在冻结 snapshot.json 与 plan.json 中出现 0 次，只出现在这一条注记里。
```

所有校验器都放行了，因为**token 只在结构槽位里被验**（`evidence[]`、`from`/`to`、`taskRef`、`member.taskRef`），**散文里没人验**（`note`、`expectation`、`interpretation`、`currentBoundary`、`question`、`reason`、`summary`、`title`）。于是回复可以在散文里编造一个 token 形状的指称而不被发现。

这与 `gap-domain-history-synthesis-units-printed-in-v4-citation-form`（units 块印被拒写法）同族：都是"引用正当性"，但那条修的是**印出来的形式**，这条修的是**验的范围**。

<!-- dedup-ref -->
机制查重：`gap-domain-history-mechanical-claim-checks`（done）把 attempt 失败原因印出来、把 `depends_on` 方向做成判据；本任务不重复它们，只把 token 校验的范围从结构槽位**扩展到散文**。`gap-domain-history-compact-fact-citations`（done）建立 token 与 `legacyEvidenceOfTokens`，不重建。

## Plan

1. 新增具名拒绝 `answer-prose-ref-unresolved`：decode 时扫描契约携带的**散文字段**（在**一处**枚举这些字段，取自解码后载荷自身的形状；⛔ 不扫描任意 JSON，⛔ 不扫描已有自己判据的结构化引用槽位），发现 `/[tsf][0-9a-f]{6}-\d{2}/` 形状且该 catalog 未绑定的子串即拒绝，点名字段路径、token 与 shard。
2. catalog 绑定过的 token 出现在散文里是**合法**的（注记本可以回指已引用过的 ref）。
3. 该拒绝归入**可修复**族 + `reference` 注记类（它是一个能靠重读 prompt 修正的引用缺陷）。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-prose-token-resolution.test.mjs` 退出码 0，含四臂：`ARM PROSE-REF-RESOLVED`、`ARM FABRICATED-PROSE-TOKEN-REFUSED`、`ARM STRUCTURED-SLOTS-UNCHANGED`、`ARM REPAIR-NOTE`
- [x] `ARM PROSE-REF-RESOLVED` 是负控制：catalog 绑定过的散文 token **必须被接受**（证明不误杀合法回指）
- [x] `ARM STRUCTURED-SLOTS-UNCHANGED`：结构槽位里的坏 token 仍产生它**自己**的拒绝码，不是新码
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红（既有红只有 `domain-history-compact-pilot-checker`，若不同请点名）

## DoD

- [x] 判据能取假：把散文扫描关掉 ⇒ 臂 2 红（读数记进任务体）
- [x] 变更落在 develop，`task_check` 返回 `ok:true`
- [x] 任务体记录复核给出的 `tbbd11d` 逐字读数（含"在 snapshot/plan 中出现 0 次"这一实测）作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-prose-token-resolution.test.mjs
- plugin/test/domain-history-corrective-retry.test.mjs
- docs/references/domain-history-answer-contract.md
- tasks/gap-domain-history-prose-token-resolution.md

## Evidence

**AC1 — 退出码 0（实跑）。** `bash scripts/test.sh plugin/test/domain-history-prose-token-resolution.test.mjs` ⇒ `EXIT=0`，`ℹ tests 5 / pass 5 / fail 0`。四臂齐备并全绿，另有第五臂 `5 ARM SYNTHESIS-PROSE-REFUSED`（全局 synthesis pass 的散文槽位走同一规则）：

```
✔ 1 ARM PROSE-REF-RESOLVED: prose that cites a catalog-bound token decodes
✔ 2 ARM FABRICATED-PROSE-TOKEN-REFUSED: a prose token the catalog does not bind is refused by name
✔ 3 ARM STRUCTURED-SLOTS-UNCHANGED: a bad token in evidence[] still produces ITS OWN code
✔ 4 ARM REPAIR-NOTE: the new code is repairable and takes the reference note
✔ 5 ARM SYNTHESIS-PROSE-REFUSED: themes[].title, themes[].summary and relations[].note are scanned too
```

**AC2 — 负控制确是真负控制（读断言，不读标题）。** `test.mjs:241-256`：注记写回两个本次 prompt 印过的 token（`prose-alpha`/`prose-beta`），断言 `decoded.ok === true`，且断言注记**逐字携带**（`decoded.value.relations[0].note === payload.relations[0].note`，散文被搬运而非被解释）。同一条注记里还塞了**三个非 token 形状的诱饵**——`s7f3a1-03`（五字节十六进制，少一位）、日期 `2027-01-01`、64 位摘要——它们**必须不被拒**；一个"看见像 id 就拒"的扫描会在这里红（硬规则 2：按位置判定，不按关键词）。

**AC3 — 结构槽位保留自己的码（含 `notEqual` 这一半）。** `test.mjs:307-328`：`evidence[]` 塞坏 token、散文留干净 ⇒ `code === "answer-unknown-ref"`，**并显式 `assert.notEqual(refused.code, NEW_CODE)`**，subject 为 `unit.tasks[0].development.evidence[0]`。反向那一半也在：散文写**合法**回指同时 `evidence[]` 仍坏 ⇒ 仍是 `answer-unknown-ref`（绑定过的散文 token 不会把结构缺陷顶成新码）。

**AC4 — 比判据要求的更干净（点名实测）。** `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` ⇒ `EXIT=0`，glob 命中 21 个文件，`ℹ tests 268 / pass 268 / fail 0`。**零红**：判据允许的那一个既有红 `domain-history-compact-pilot-checker` 本次**也没有红**（文件仍在，`plugin/test/domain-history-compact-pilot-checker.test.mjs`）。所以"不新增红"成立，且实测比判据宽松上限更好。

**DoD1 — 判据能取假（关掉扫描的读数）。** 把 `proseOccurrencesOf(...)` 换成空数组（扫描一个槽位也不访问，其余代码一字未动），直接跑该测试文件：

```
✖ 2 ARM FABRICATED-PROSE-TOKEN-REFUSED … AssertionError [ERR_ASSERTION]: a fabricated prose token was accepted
✖ 5 ARM SYNTHESIS-PROSE-REFUSED
ℹ tests 5 / pass 3 / fail 2
EXIT=1
```

**关键是这两个红的可归因性**：臂 1、3、4 **同时保持绿**。所以关掉散文扫描只打掉"散文里编造的 token 被拒"这一件事，没有连带打断合法回指、结构槽位判据或修复注记——臂 2 的红是这条判据的，不是整体崩坏的回声。随后 `git checkout --` 还原，`git diff --stat HEAD` 为空（与 HEAD 逐字节一致）。

**DoD3 — `tbbd11d` 逐字读数，以及一个必须写下来的更正。** 复核原文：`rel:15623fedbdf32181` 的 note 是「task tbbd11d-02 consumes … that tbbd11d-01 establishes」，且 `tbbd11d` 在冻结 snapshot/plan 中出现 0 次。这条实测**复核为真**：

```
$ grep -rl "bbd11d" .quay/reports/snapshots/ | wc -l
0
```

但"在 snapshot/plan 中出现 0 次 ⇒ 该 token 是编造的"这个**推论不成立**，我实测了对照，对照推翻了它。同一 run 的 `analyzer-attempts/task_units_u002-3ea385ed3f5a--e2-a1.json` 里，`tbbd11d-01`/`tbbd11d-02` **出现在结构槽位并被解析了**：原始回复带 `taskRef:"tbbd11d-01"`、`taskRef:"tbbd11d-02"`、关系 `from:"tbbd11d-02"` `to:"tbbd11d-01"`，解码后载荷把它们解析成真实 task id：

```
tasks[0].taskId = gap-domain-history-shared-report-runtime      ← 由 tbbd11d-01 解析
relations[0].fromRef = gap-domain-history-task-theme-synthesis  ← 由 tbbd11d-02 解析
relations[0].toRef   = gap-domain-history-shared-report-runtime
```

⇒ **该 shard 的 catalog 确实绑定了 `tbbd11d`**。token 是**按 shard 打印的别名**，按其构造**本来就不出现在 snapshot.json 的原始文本里**——「在 snapshot/plan 中出现 0 次」对**每一个**catalog token 都成立，因此它不能区分"编造"与"合法绑定"（硬规则 4：一个结构上不可能取假/区分不了两态的量不是测量；硬规则 3b：不能把"读不懂"与"合格"挤进同一个取值）。

**对这个实例的直接后果（必须说清楚）**：按本任务 Plan 第 2 条与臂 1 的负控制，**catalog 绑定过的散文 token 是合法的**，所以新检查**不会**拒绝这条注记——它没错，也不该拒。该注记在已发布报告里可观察到的缺陷是**另一种**：一个**未被解析的内部 token**（`tbbd11d-02`）漏进了发表散文，读者无从解析它。那是**发表面泄漏/可读性**缺陷，不是编造指称。本任务实现的机制仍然成立且有价值（臂 2 证明它拒真的未绑定 token），但 DoD 要求的"作为因果证据"这一框架**不被我的实测支持**，故在此如实记录而不是照抄。**留给 owner 裁决**：若要把这个真实实例也纳入机械判据，需要的是"散文里出现内部 token 别名 ⇒ 应解析/或应禁止"这一条**新判据**，与 `answer-prose-ref-unresolved`（未绑定才拒）是不同的一条。

**ADR-007 暗轴记录。**

- L_G archguard: cycles=0 (scope `domain-history`, 422 entities / 1688 relations, maxScc=1, analyzed at merged head `e2efea51926c`; `.archguard/` artifact removed after the reading)

**门与漂移读数。** `registry-bare-filename-scan --check` ⇒ `EXIT=0`（PASS：11 referenced scripts + 1111 extra-kind refs，dead set 无命中）。`anti-drift-touches-check` 首轮点名 3 个越界文件（`compact-answer.ts`、`domain-history-corrective-retry.test.mjs`、`docs/references/domain-history-answer-contract.md`），三者都是本任务的真实落点，已在 `## Touches` 补declare。scoped 门 `scripts/test.sh --for-task … --allow-thin` 首轮 `EXIT=3 PREBUILT_DIST_STALE`——成因是我做取假实验时 `git checkout` 还原 `compact-answer.ts` 刷新了 mtime（**内容与 HEAD 逐字节一致**，`git diff --stat HEAD` 为空），按脚本给的官方修法重建 dist 后重跑。
