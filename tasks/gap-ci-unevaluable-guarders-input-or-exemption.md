---
id: gap-ci-unevaluable-guarders-input-or-exemption
title: gate-event-coverage-check 与 direct-to-develop-bypass-check 在 CI 上结构性恒为
  NOT-EVALUATED——要么给 CI 可得的输入，要么登记具名豁免并移出「已布防」清单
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

**现象（直接量，2026-12-14，两次独立 run 各一条）**：
- run 49217579578 `:1705-1706` 与 run 49288369795 `:1299-1300` 都出现：
  `STATIC_CHECK_NOT_EVALUATED: gate-event-coverage-check`
  `STATIC_CHECK_NOT_EVALUATED: direct-to-develop-bypass-check`
- 本地同一 commit 上，`gate-event-coverage-check` **PASS**（窗口 2026-12-11..13 覆盖率 100%）、`direct-to-develop-bypass-check` 退出 **3**。

**为什么 CI 上恒不可评估**：
- `gate-event-coverage-check.ts` 头注释自述「载体读不到 / git 不可用 / 窗口内零落地 ⇒ exit 3 NOT-EVALUATED」，它读的是 `.quay/gate-events.jsonl`——该文件 **gitignored**，CI 的干净检出里不存在 ⇒ 结构性缺席。
- `direct-to-develop-bypass-check` 读 ref 历史（reflog / `rev-list` 分类）；CI 检出没有这些本地 ref 与 reflog ⇒ 同样落到第三态。

**问题不是「它们红了」，而是「它们什么都不说」**（硬规则 9：可见性 ≠ 执行）：两条 `STATIC_CHECK_NOT_EVALUATED` 每次 run 都出现、每次都被读者当噪声跳过。于是一个**从未在 CI 上真正评估过**的判据，与一个**评估过且合格**的判据在记录上同形——除非读者去读本地读数，而那正是没人做的事。

**上一条 run 已确认这不是退出码问题**：`tasks/gap-develop-ci-red-node20-floor-and-static-not-evaluated.md`（done）AC1 逐字证明三条 NOT_EVALUATED 是「自称的第三态、不是失败」。所以本条**不重开那个结论**，只处理「恒定失明」这一维。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-develop-ci-red-node20-floor-and-static-not-evaluated.md`（done）确认第三态非致命，未处理失明。`tasks/gap-direct-to-develop-bypass-check-git-fixture-cost.md` 与 `…-per-commit-git-subprocess-cost.md`（均 done）是**性能**任务（子进程数与墙钟），不涉及「CI 上结构性不可评估」。`tasks/gap-complete-gateevent-coverage-has-a-residual-gap.md`（done）建的是覆盖率判据本身，其已知例外是**推导式** bootstrap cutoff，不是 CI 检出的缺席。`tasks/gap-ac69-malformed-record-exits-3-and-passes-the-static-gate.md`（done）确立「读不到 ⇒ 3」，本条接受该语义并追问：**既然 CI 上恒读不到，这条判据的「已布防」身份还成立吗？**

## Plan

1. **先分类**（⛔ 不预设哪一边对）：
   - `gate-event-coverage-check` 的对象是一条**历史事实**，而 CI 是干净检出 ⇒ 它**结构上不适合**在 CI 评估。⇒ 走「具名豁免」：在**声明面**（不是散落的注释）登记 `ciScope: not-applicable` + 一句 why + 本地/生产执行者是谁。
   - `direct-to-develop-bypass-check` 的对象是**该检出自己的 ref 历史**，CI 上本该可得 ⇒ 走「补输入」：让它在 `fetch-depth: 0` 的检出上可达（已有先例：`ci.yml:167-172` 的「Materialize the develop ref」步骤就是为同类问题加的）。
2. **「已布防」清单必须机械读取声明面**：登记后，`STATIC_CHECK_NOT_EVALUATED` 对这些具名项**不再逐次打印**（噪声源消失），但它们仍出现在一个「本 run 未评估清单」里（可审计）。⛔ 不得只是把打印删掉。
3. **反作弊**：一个未登记的 checker 落到 NOT-EVALUATED 时仍必须逐次打印（否则登记面就成了静音开关）。

## AC

- [ ] AC1（能取假，direct-to-develop 半边）：在**模拟 CI 的干净检出**（例如 `git clone --depth 1` 到临时目录）上跑 `direct-to-develop-bypass-check`，改前 exit 3；补输入后 exit 0 或 1（**可评估**）。贴两次读数与所用检出命令。
- [ ] AC2（能取假，gate-event 半边）：在同一个干净检出上跑 `gate-event-coverage-check`，断言它**仍然** exit 3（对象不可得是设计），且它的具名豁免**在声明面**可读到（`grep` 出那一行）。
- [ ] AC3（反作弊负控制）：一个**未登记**的 checker 落到 NOT-EVALUATED 时仍打印 `STATIC_CHECK_NOT_EVALUATED: <name>`；一个**已登记**的不打印该行但出现在「本 run 未评估清单」里。贴两次输出。
- [ ] AC4（生产载体）：改动落地后的下一次 develop CI run 的静态相位日志里，`STATIC_CHECK_NOT_EVALUATED` 的**未登记**项为 0（`gh run view <id> --log | grep 'STATIC_CHECK_NOT_EVALUATED'`），并贴出该 run id。
- [ ] AC5（回归）：`node --test plugin/test/gate-event-coverage-check.test.mjs` 与 `plugin/test/direct-to-develop-bypass-check.test.mjs` 全绿。

## DoD

两条判据各自有了**如实的身份**：一条补上 CI 可得的输入并真的在 CI 上评估，一条在声明面登记为 CI 不适用并附 why 与执行者；「已布防」清单由声明面机械派生而不是靠读者记得；AC1–AC5 全勾且各附实测读数。

## Touches

- tasks/gap-ci-unevaluable-guarders-input-or-exemption.md
- plugin/scripts/gate-event-coverage-check.ts
- plugin/scripts/direct-to-develop-bypass-check.ts
- plugin/scripts/runner-static-gate.ts
- .github/workflows/ci.yml
- plugin/test/gate-event-coverage-check.test.mjs
- plugin/test/direct-to-develop-bypass-check.test.mjs

## Blocker

**2026-12-14T15:55:16.032Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: clone 之后的真直投必须 RED（⛔ 创建括注不得把它洗成 fan-in）: { [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/direct-to-develop-bypass-check.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：c0bdeaef-a8b3-44c0-a765-f9f3b2846d93
