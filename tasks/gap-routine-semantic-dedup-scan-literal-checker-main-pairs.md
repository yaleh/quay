---
id: gap-routine-semantic-dedup-scan-literal-checker-main-pairs
title: "semantic-dedup-scan: Pair-1 mains differ only in
  name/description/violation render; pair-2 already shares parseArgs+walker,
  leaving identical glue; no template exists."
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
Pair-1 mains differ only in name/description/violation render; pair-2 already shares parseArgs+walker, leaving identical glue; no template exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796485979137` · ts `2026-12-05T15:52:59.137Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/kernel-sibling-resolution-check.ts:529`
- `plugin/scripts/target-identity-literal-check.ts:293`
- `plugin/scripts/worktree-namespace-literal-check.ts:121`
- `plugin/scripts/serve-binding-literal-check.ts:207`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T15:52:59.137Z

## Disposition（复核结论 = 修掉，不是「已注意到」）

**复核**：载体行 `.quay/routine-findings.jsonl:4182`（finding）与 `:4196`（filing-round，dedup_state 记
`literal-checker-main-pairs` accepted / `done-only`）逐字确认。读四份 `main()` 后，finding 的描述成立：

- **Pair-1** = `kernel-sibling-resolution-check.ts` + `target-identity-literal-check.ts`：两份 `main()`
  逐行同形（`--help` 臂 / `flagValue(argv,"--root")` / `argv.includes("--json")` /
  `argv.includes("--no-block")` / `{status,ok,surface,violations,total}` JSON / NOT-EVALUATED→3 /
  REPORT-ONLY→0 / RED→1），差异只有 checker 名、help 文案、单条违例的 render。
- **Pair-2** = `worktree-namespace-literal-check.ts` + `serve-binding-literal-check.ts`：parseArgs 与
  walker 早已共享，剩下的胶水仍是逐字相同的 `usage: "[--root <dir>] [--json]"` spec、root 默认、
  `JSON.stringify(report, null, 2)` 臂、`PASS|FAIL` 行、`report.ok ? 0 : 1`。
- **5b（修好一个 ≠ 只有一个）**：`plugin/scripts/registry-path-literal-check.ts` 是 Pair-2 的**第三个**
  同一胶水副本（finding 未点名）—— 一并迁走。

**处置（fix）**：在 `plugin/scripts/gate-script-base.ts` 新增两个共享 CLI 模板（该文件 capability-catalog
的 QUESTION 正是「Do TypeScript gate scripts share the framework primitives they need?」）：

- `runCheckerCli(argv, spec)` — 三态 verdict（`--root`/`--json`/`--no-block`，exit 0/1/3），
  供 Pair-1 两个 checker；
- `runReportCli(argv, spec)` — `{ok, reason}` 报告（`--root`/`--json`，exit 0/1），
  供 Pair-2 两个 checker + registry-path（第三个副本）；
- `parseRootJson`（私有）+ `checkerVerdictExitCode`（导出、可直测）：flag spec、root 解析、
  `--json` 臂、流选择、退出码映射各只有一份。

每个 checker 只保留**它自己的**东西：名字、help 文案、check 函数、（报告族）advisory render。

**为什么是「提取」而不是「已有机制在管」**：本仓确有一条既存机制（`gate-script-base-adoption.test.mjs`
的 family-wide ratchet），但它的判据是 `baseParseArgs(` 出现在文件里 —— 对 Pair-1 的两份**恒假**
（它们从不用该 parser），对 Pair-2 的三份只能挡住「重造 token loop」，挡不住「重造 parse spec /
JSON 臂 / PASS|FAIL 行 / 退出码映射」。即失败点在**判据宽度**，不在机制本身；故补的是判据（见下）。

**防复发产物（能取假）**：
- `plugin/test/literal-checker-main-template.test.mjs`（新增）：五个 carrier 不得再出现 7 个胶水原子
  中的任何一个、且各调用恰好一个模板；谓词用「抽取前/抽取后」两份合成源码**双向**验证（前 → 命中、
  后 → 清零），另加 CLI 行为臂（真仓 PASS exit 0 / 违例树 RED exit 1 / `--no-block` → 0 /
  NOT-EVALUATED 在 `--no-block` 下仍 exit 3 / `--json` 可解析）。
- `plugin/test/gate-script-base-adoption.test.mjs`：`templated` 臂（`runCheckerCli(`/`runReportCli(`）
  让「经模板委托」也算「经共享 parser 解析」，并把 Pair-1 两份加进 CARRIERS。property 未松：仍是
  「本模块经共享 parser 解析、自己不留 spec/token loop」，且双向负控保留。
- `plugin/scripts/checker-mechanical-spine-check.ts`：C2「claims --json ⇒ 有 JSON primitive」补一条一
  跳委托臂（`runCheckerCli`/`runReportCli` 自己 own `JSON.stringify`）——否则「把 main 交给模板」会被
  误判成「声称 --json 却不产出 JSON」（实测：补前 1 violation，补后 0）。

## Disposition evidence（可跑）
```
# finding 在载体里
grep -n '"findingId":"literal-checker-main-pairs"' .quay/routine-findings.jsonl   # → :4182 (finding), :4196 (filing-round)
# 五个 carrier 的胶水原子计数 = 0/0/0/0/0（7 个原子 × 5 文件）
node --test plugin/test/literal-checker-main-template.test.mjs                     # → 10 pass / 0 fail
node --test plugin/test/gate-script-base-adoption.test.mjs                         # → 26 pass / 0 fail
node --test plugin/test/{kernel-sibling-resolution,target-identity-literal,worktree-namespace-literal,serve-binding-literal,registry-path-literal}-check.test.mjs  # → 65 pass / 0 fail
node --experimental-strip-types plugin/scripts/checker-mechanical-spine-check.ts --root .  # → 142 checker(s), 0 violation(s)
node --experimental-strip-types plugin/scripts/<each of the five>.ts --root .       # → PASS, exit 0（行为未变）
```

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `literal-checker-main-pairs`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796485979137`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Dark axis (ADR-007)
该轴仍暗,理由:本次是纯抽取（五份 main 的胶水搬进 gate-script-base.ts 的两个模板），未新增或删除任何模块间依赖边、包边界或入口，L_D/L_G 拓扑与环数无新读数可量（archguard 读数不变）。

## Touches
- `plugin/scripts/kernel-sibling-resolution-check.ts`
- `plugin/scripts/target-identity-literal-check.ts`
- `plugin/scripts/worktree-namespace-literal-check.ts`
- `plugin/scripts/serve-binding-literal-check.ts`
- `plugin/scripts/registry-path-literal-check.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/checker-mechanical-spine-check.ts`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `plugin/test/literal-checker-main-template.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-literal-checker-main-pairs.md`

## Blocker

**2026-12-06T19:38:32.418Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-literal-checker-main-pairs/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-literal-checker-main-pairs"
PASS: 1 delta task file(s) + neighbours (1 task(s) total) — no split-or-commit violation attributable to this delta (base develop); the whole-store pass remains at the full-tier gate.
test-impl-census: checked 1089 test files · clean 1089 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
test-isolation-check — 1089 glob file(s), 19 current violation(s) [fixed-path-write=10 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
  packages/quay-native/test/gate-checked-state.test.mjs:fixed-path-write  (line 26) const tasksDir = path.join(__dirname, ".tmp-gate-checked-state-test");
PASS: all 19 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 18 write-verb call(s) across 2 executed input(s), 0 inside the tree — delta against develop (2 of 10 delta path(s) judged; unchanged test files are NOT judged by --changed)
- run_id：wk-prod-anchor
- session_id：c10a7b75-4347-4a03-beae-a2f60a1ae181
