---
id: gap-routine-semantic-dedup-scan-root-pintmproot-argv-dup
title: "semantic-dedup-scan: Two byte-identical argv IIFEs parsing
  `--root`/`--pin-tmp` by index in one routine pair — the exact shape that
  drifts when a `--flag=value` form is added to on"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Two byte-identical argv IIFEs parsing `--root`/`--pin-tmp` by index in one routine pair — the exact shape that drifts when a `--flag=value` form is added to one and not the other; note `flagValue` in gate-script-base is not a drop-in (rejects values starting with `--`, no path.resolve, no cwd fallback)

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|root-pintmproot-argv-dup`
- 观测符号：`root`、`pinTmpRoot`
- 涉及文件：
- `plugin/scripts/discovery-method-routine.ts:2168`
- `plugin/scripts/open-semantic-discovery-routine.ts:5597`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract — one shared argv path-flag reader

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|root-pintmproot-argv-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## Disposition
**修掉（extract 落地）。不是「已有机制在管」——事实上没有任何机制在读这两个 flag。**

1. **共享读取器**：`plugin/scripts/gate-script-base.ts` 新增 `pathFlag(argv, name) = flagValue(argv, name)` 后 `path.resolve`，缺席 ⇒ `undefined`。它不自带默认值，与既有 `resolveRoot(rootArg, defaultRoot)` 分工：
   `--root` 走 `resolveRoot(flagValue(argv, "--root"))`（缺席 ⇒ cwd），`--pin-tmp` 走 `pathFlag(argv, "--pin-tmp")`（缺席 ⇒ 未给）。
   **为什么不是「一个带默认值的函数」**：合并后返回类型对每个调用点都退化成 `string | undefined`，包括那些没有 root 就不成立的调用点——那正是 硬规则 3b 的形态。
2. **两条 routine 的 `main()` 现在逐字相同地读两个 flag**（`discovery-method-routine.ts` 与 `open-semantic-discovery-routine.ts`）：
   `const root = resolveRoot(flagValue(argv, "--root"));` / `const pinTmpRoot = pathFlag(argv, "--pin-tmp");`
   私有 IIFE 全部删除 ⇒ finding 点名的漂移形态（一处学会 `--flag=value` 另一处没学）不再可能：token 归属只剩 `flagValue` 一处。
3. **唯一一处行为差异，已记录**：`--pin-tmp ""` 旧读作「未给」（falsy 形），现读作 cwd（`path.resolve("")`），与 `resolveRoot` 已文档化的 `--root ""` 读法一致。取 new 是因为旧形正是本模块专门退役掉的「调用方传了值却被读成没传」。
   `--pin-tmp --json`（flag 当值）旧读作 `<cwd>/--json`，现读作 `undefined` —— 同为 flagValue 的既有契约。
4. **5b sweep（同族实例，`codeOnlyText` 去注释后按行计数）**：`plugin/scripts/*.ts` 里仍按 index 读 `--root` 的文件 **16 个 / 16 行**，前 3 条：`adr016-screen-use-check.ts:404`、`commit-message-verified-check.ts:202`、`config-key-consumer-check.ts:370`（两条 routine 已不在其中）。
   **记录，不并入**：这 16 处是**不同契约**（三处对畸形形态 emit 用法 FAIL、`prod-data-audit` 答 `null`、`repo-root-derivation-check` 不给值就保留原 root），折进 `pathFlag` 会静默改掉各自的缺席/畸形语义。
   **唯一确属可折的候选**（记录待后续、本任务 Touches 之外）：`quay-init-closure-assertion.ts:290` 的 `args.includes("--root") ? args[args.indexOf("--root") + 1] : repoRoot()` 与既有 `resolveRoot(flagValue(...), repoRoot())` 同形。
5. **防复发（这是处置的一部分，不是附赠）**：`plugin/test/gate-script-base.test.mjs` 新增 10 条 —— 6 条钉 `pathFlag` 的读取规则（绝对/相对/缺席/flag 当值/`--flag=value`/空串），4 条是 ratchet：
   单一定义（硬规则 8）、两条 routine 均不得再按 index 解析这两个 flag、**两条 routine 必须携带同一条共享读取语句**（漂移若再发生，测试先红）、以及谓词的已知为真干跑（硬规则 2 的零计数半边）。
6. **实跑读数**：
   - `node --test plugin/test/gate-script-base.test.mjs` ⇒ `tests 128 / pass 128 / fail 0`（新增 10 条全绿）。
   - **负控制**：把 `open-semantic-discovery-routine.ts` 的 `--pin-tmp` 改回旧 IIFE ⇒ `fail 2`（「不得按 index 解析」+「两条必须同形」双双变红），改回后复绿 ⇒ ratchet 能咬。
   - 行为未回退：`plugin/test/discovery-method-routine.test.mjs` ⇒ `60/60`；`plugin/test/open-semantic-discovery-routine.test.mjs` ⇒ `132/132`（两者都真跑 `--once --root …` CLI）。
   - 端到端读法：从 worktree 内以相对 `--root probe-root` 跑两条 CLI，输出的 `root` 均为解析后的绝对路径（`…/.quay/tmp-argv-probe/probe-root`）。
7. **Touches 注记更正（本次实跑发现）**：`gate-script-base.ts` 那一条的括号注记原写作「新共享读取器 …」，而 `select-static-checks-for-touches.ts` 的 `fullWidthNewScriptPaths` 把插件脚本行首的 `（新…）` 读作**新建文件**标记 ⇒ 要求 Touches 同时授权 `plugin/scripts/capability-catalog-declarations.json`，scoped 静态闸以 `touches-missing-registration` 直接拒绝（`selection FAILED`）。**该文件并非新建**（只在既有模块内加一个导出名），故改的是注记措辞（「共享读取器 …」），不是给一个不存在的注册动作开放授权。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `root-pintmproot-argv-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/discovery-method-routine.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/gate-script-base.ts`（共享读取器 `pathFlag` 的唯一家 —— finding 的 requested action 就是「one shared argv path-flag reader」，它必须落在一个共享模块里）
- `plugin/test/gate-script-base.test.mjs`（读取规则 + ratchet）
- `tasks/gap-routine-semantic-dedup-scan-root-pintmproot-argv-dup.md`

该轴仍暗,理由:改动不新增任何跨模块 import 边（两条 routine 早已 import `gate-script-base.ts`，新增的只是同一模块内的导出名；`gate-script-base.ts` 自身未新增 import），L_D/L_G 依赖图无可读 delta。

## Blocker

**2026-12-29T15:21:09.983Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every line of the production carrier parses [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs]
- run_id：wk-prod-anchor
- session_id：d28a3520-b3c5-4826-96d8-d061c600dbcb
