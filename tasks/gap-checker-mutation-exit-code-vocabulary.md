---
id: gap-checker-mutation-exit-code-vocabulary
title: checker-mutation-check 对「未评估」发 exit 2，而 run_checker 只把 3 当第三态 ⇒「没评估成」被读成「判据红」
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

**两套词汇表（逐字读码）**：
- `plugin/scripts/checker-cost-lib.sh:27` `RUN_CHECKER_EXIT_NOT_EVALUATED=3`，`:24` 注释逐字「exit 3 = NOT-EVALUATED (exit 0 = PASS, 1 = RED, 2 = usage/env error)」；`:158`/`:197` 把 3 映射成 `STATIC_CHECK_NOT_EVALUATED`（第三态，不 fail-closed）。
- `plugin/scripts/checker-mutation-check.ts:549` `if (out.notEvaluated.length > 0) out.overall = 2;` —— 「无法评估」用的是 **2**（该脚本自己的 usage/env 码）。

⇒ 一个 case 跑不起来时，静态门把它读成 **RED**（`STATIC_CHECK_FAILED: checker-mutation-check exit=2`，run 49288369795 `:1297` 逐字），而不是它自身注释里承认的第三态。

**为什么现在会伤人**：`notEvaluated` 的来源是可观测性最差的那些路径——`#not-evaluated:` 通道（`:510-512`）与 `case exited <未知码>`（`:535`）。前者在 CI 上由环境崩溃产生（见 `tasks/gap-checker-mutation-precondition-three-state.md`），后者是 case 契约偏离。二者都不是「某个 checker 在缺陷下仍绿」。

<!-- dedup-ref -->
**去重核对（5b：修好一处 ≠ 只此一处）**：`tasks/gap-not-evaluated-harness-third-state.md`（done）AC3 逐字要求「spec-declaration-point 的 exit 2 与另三个的 JSON 字段 NOT-EVALUATED 都迁到统一约定（grep 无互不相容的 exit 2 语义残留）」——本条就是那次迁移**漏掉的兄弟实例**，且它与被迁移者同形（同一套 0/1/2/3 语义里的 exit 2）。`tasks/gap-ac69-malformed-record-exits-3-and-passes-the-static-gate.md`（done）确立的方向相反且不冲突：**已读到但结构非法** ⇒ 1（红），**读不到** ⇒ 3（第三态）。本条把 mutation check 的「读不到」归到 3，并保留「case 确实坏了 / stayed-green / always-red」⇒ 1。

## Plan

1. **只改「未评估」这一支**：`out.notEvaluated.length > 0` ⇒ `out.overall = 3`。⛔ 保持 `out.overall = 2` 的两处 **usage 错误**（`:439` `--only` 未注册、`:446` `--only` 空）不变——那两个确实是「调用方用错了」。
2. **保持红的一支**：`stayedGreen / alwaysRed / errorNames / uncovered` 仍为 1（`:545`）。
3. **区分「case 契约偏离」**：`case exited <未知码>`（`:535`）归入 `errorNames`（已是 1），⛔ 不要塞进 notEvaluated。
4. **同步文档与测试**：头注释 `:57-71` 的退出码表、`plugin/test/checker-mutation-check.test.mjs` 里对 2 的断言、以及 characterization 测试的契约。
5. **落地时补充（precedence，Plan 未写明但 DoD 要求「违规仍 1」）**：`out.notEvaluated` 非空时只在**没有违规**时才置 3（`else if`）；违规（含 empty manifest）仍 1 并压过 3 —— 3 在 harness 里非 fail-closed，若它压过真实 stayed-green 发现，RED 会被读成 GREEN（本机件存在的意义反转）。`--check-changed` 的 `rc = outcome.overall === 2 ? 2 : 1` 同步改为 `rc = outcome.overall`，否则 3 在那里被折叠回 1。

## AC

- [x] AC1（能取假）：一个 `#not-evaluated:` 的 case 使 `checker-mutation-check --check` 退出 **3**（不是 2、不是 0），且 stderr 出现 `STATIC_CHECK_NOT_EVALUATED` 而非 `STATIC_CHECK_FAILED`。通过 `source plugin/scripts/checker-cost-lib.sh` + `run_checker checker-mutation-check …` 走生产路径取证，贴出 rc 与两行机器行。 — 实测（fixture root=/tmp/cmc-evidence-ujEfAU，含一个 malformed case）：`bash plugin/scripts/checker-mutation-check.sh --repo-root … --check --only fake-pass,fake-malformed` ⇒ **rc=3**，plain 报告 `not_evaluated: 1` + `RESULT: NOT-EVALUATED — at least one case file could not be evaluated …`；`source plugin/scripts/checker-cost-lib.sh; run_checker "fake-mutation-check" bash … --check --only fake-pass,fake-malformed` ⇒ **rc=0**，stderr 逐字 `STATIC_CHECK_NOT_EVALUATED: fake-mutation-check`（⛔ 无 `STATIC_CHECK_FAILED`）。
- [x] AC2（负控制，红仍在）：一个 stayed-green 的 case 仍使 `run_checker` 打 `STATIC_CHECK_FAILED: checker-mutation-check exit=1`。贴出读数。 — 实测（同一 fixture，`--only fake-pass,fake-stayed-green`）：raw **rc=1** 且 `MUTATION fake-stayed-green: stayed-green`；`run_checker` **rc=1**，stderr 逐字 `STATIC_CHECK_FAILED: fake-mutation-check exit=1`（⛔ 无 `STATIC_CHECK_NOT_EVALUATED`）。
- [x] AC3（usage 码不动）：`--only` 传未注册名字仍 exit 2 且**不**打 `STATIC_CHECK_NOT_EVALUATED`。贴出读数。 — 实测：raw **rc=2**，stderr `checker-mutation-check: ERROR — --only names an unregistered checker: no-such-checker`，该 stderr 中 `STATIC_CHECK_NOT_EVALUATED` 计数 **0**；经 `run_checker` **rc=2** 且 stderr `STATIC_CHECK_FAILED: fake-mutation-check exit=2`（fail-closed 语义未变）。
- [x] AC4（5b 扫描）：用 `grep -n "exit 2\|overall = 2\|EXIT_.*= *2" plugin/scripts/checker-mutation-check.ts` 列出仍以 2 表达「未评估」的每一处，逐处说明它为什么**不该**是 3（或修掉）。贴出命中数与前 3 条。 — 命中数 **5**（改动后实测）：①`:80` 注释「this state used to exit 2 —」＝本次改动的记录本身（描述旧值，不是代码）；②`:116` `NOT-EVALUATED … exit 0, NOT as exit 2`＝`--check-changed` 的另一条轴（无 delta base ⇒ 无可判，scoped runner 对任意非 0 都会 abort，故保持 0），非「以 2 表达未评估」；③`:444` `--only` usage 错误的注释；④`:455` + ⑤`:462` 两处 `out.overall = 2` ＝ `--only` 未注册 / `--only` 空，**确实是调用方用错**，保持 2（⛔ 不改 3）。前 3 条逐字：`:80:// ⛔ EXIT-CODE VOCABULARY (gap-checker-mutation-exit-code-vocabulary): this state used to exit 2 —` / `:116:// NOT-EVALUATED is reported as an explicit \`NOT-EVALUATED\` LINE with exit 0, NOT as exit 2 — a` / `:444:  // error (exit 2), never a silent no-op — a narrowed run that silently ran nothing would be`。⇒ 代码里已无以 2 表达「未评估」的实例。
- [x] AC5（回归）：`plugin/test/checker-mutation-check.test.mjs` 与 `plugin/test/checker-mutation-check-characterization.test.mjs` 全绿。 — 实测：`bash scripts/test.sh --for-task gap-checker-mutation-exit-code-vocabulary --allow-thin` ⇒ **rc=0**；其中两个文件合计 `tests 29 / pass 29 / fail 0`（characterization 15/15，含新增「not-evaluated 退出 3」与「违规压过第三态 ⇒ 1」两条；主测试 14/14，含新增的 run_checker 生产路径三态/负控/usage 三条）。

## DoD

mutation check 的「未评估」与 harness 第三态使用同一个退出码；usage 错误与违规仍各自保持在 2 / 1；AC1–AC5 全勾且各附实测读数。

- L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（本任务 worktree 实跑 `node --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS, exit 0；本 diff 只改 checker 的退出码映射 + 两个测试文件，未新增/删除模块或依赖边）

## Touches

- tasks/gap-checker-mutation-exit-code-vocabulary.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-mutation-check.sh
- plugin/scripts/checker-cost-lib.sh
- plugin/test/checker-mutation-check.test.mjs
- plugin/test/checker-mutation-check-characterization.test.mjs

## Blocker

**2026-12-14T15:10:20.644Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-checker-mutation-exit-code-vocabulary.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 49dbc48c7336612297bdeedde0fad038939dbd5d observed cf82303b5d005b312fe847b6a9f4191eedcdf59e. The pre-landing checks verified 7a8321f4df4e8f2343989ecaf78880afc2c521c1 on base 49dbc48c7336612297bdeedde0fad038939dbd5d; develop is now cf82303b5d005b312fe847b6a9f4191eedcdf59e. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 7a8321f4df4e8f2343989ecaf78880afc2c521c1 was verified on base 49dbc48c7336612297bdeedde0fad038939dbd5d; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：24d1bd9f-33f9-4946-95e6-8ac168504238
