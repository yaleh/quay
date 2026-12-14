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

## AC

- [ ] AC1（能取假）：一个 `#not-evaluated:` 的 case 使 `checker-mutation-check --check` 退出 **3**（不是 2、不是 0），且 stderr 出现 `STATIC_CHECK_NOT_EVALUATED` 而非 `STATIC_CHECK_FAILED`。通过 `source plugin/scripts/checker-cost-lib.sh` + `run_checker checker-mutation-check …` 走生产路径取证，贴出 rc 与两行机器行。
- [ ] AC2（负控制，红仍在）：一个 stayed-green 的 case 仍使 `run_checker` 打 `STATIC_CHECK_FAILED: checker-mutation-check exit=1`。贴出读数。
- [ ] AC3（usage 码不动）：`--only` 传未注册名字仍 exit 2 且**不**打 `STATIC_CHECK_NOT_EVALUATED`。贴出读数。
- [ ] AC4（5b 扫描）：用 `grep -n "exit 2\|overall = 2\|EXIT_.*= *2" plugin/scripts/checker-mutation-check.ts` 列出仍以 2 表达「未评估」的每一处，逐处说明它为什么**不该**是 3（或修掉）。贴出命中数与前 3 条。
- [ ] AC5（回归）：`plugin/test/checker-mutation-check.test.mjs` 与 `plugin/test/checker-mutation-check-characterization.test.mjs` 全绿。

## DoD

mutation check 的「未评估」与 harness 第三态使用同一个退出码；usage 错误与违规仍各自保持在 2 / 1；AC1–AC5 全勾且各附实测读数。

## Touches

- tasks/gap-checker-mutation-exit-code-vocabulary.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-mutation-check.sh
- plugin/scripts/checker-cost-lib.sh
- plugin/test/checker-mutation-check.test.mjs
- plugin/test/checker-mutation-check-characterization.test.mjs