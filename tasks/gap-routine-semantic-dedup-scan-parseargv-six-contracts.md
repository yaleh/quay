---
id: gap-routine-semantic-dedup-scan-parseargv-six-contracts
title: "semantic-dedup-scan: parseArgv is not parseArgs under another name, and
  of the six only rework-predictors and runtime-usage-inventory are the same
  string-record loop while the othe"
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
parseArgv is not parseArgs under another name, and of the six only rework-predictors and runtime-usage-inventory are the same string-record loop while the other four are domain dispatchers.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parseargv-six-contracts`
- 观测符号：`parseArgv`
- 涉及文件：
- `plugin/scripts/rework-predictors.ts:1126`
- `plugin/scripts/runtime-usage-inventory.ts:1157`
- `plugin/scripts/codex-plugin-package.ts:995`
- `plugin/scripts/cross-machine-verify.ts:349`
- `plugin/scripts/task-granularity-advice.ts:890`
- `packages/quay/src/fan-in/ff-merge.ts:1058`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract the one identical string-record loop and leave the four domain dispatchers alone.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parseargv-six-contracts` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## 处置（2026-12-13，复核 + 修复）
**结论：real-duplication 成立（那份私有副本确实是同一个「字符串记录型 argv 扫描循环」），已修（extract）** ——
不是「已有机制在管」，也不是「已注意到」。finding 对六个 `parseArgv` 的切分本身也是对的：只有
`rework-predictors.ts` 与 `runtime-usage-inventory.ts` 是同一个
`--k=v | --k v | --flag → Record<string,string>` 循环；其余四个是**域分发器**（各自的入参形态/返回类型不同），
`gate-script-base.parseArgs` / `cli/flags.parseFlags` 是**spec 驱动**解析器（重复 flag 累积成数组、未知 flag 声明制、
`--help` 直接退出），把这两份宽松扫描器折进去会改变它们接受的输入语言 —— 那是行为变更，不是抽取。

修法：新 `plugin/scripts/argv-record-lib.ts` 成为**唯一实现**（导出 `parseStringRecordArgv`）；两处改为
`import { parseStringRecordArgv as parseArgv }`（`rework-predictors.ts` 再 `export { parseArgv }`，公开面与
`main()` 调用点逐字不变）。四个域分发器**一字未动**。守卫：`plugin/test/argv-record-lib.test.mjs` 在
**注释掩码后**的代码上按指纹扫 `plugin/scripts` 顶层 + `packages/*/src`，断言载体集恰好等于本模块。

**逐条可核读数（本轮实跑）**：
- 指纹扫描（`indexOf("=")` 锚 + 同窗口内 `startsWith("--")` / `slice(0, eq)` / `slice(eq + 1)` / `argv[++i]` /
  `= "true"`；`source-text-lib.codeOnlyText` 掩掉注释，故注释里提到该循环**不算**命中）：
  `develop` = **2 个载体**（`rework-predictors.ts` / `runtime-usage-inventory.ts`）→ 本分支 = **1 个载体**
  （`plugin/scripts/argv-record-lib.ts`）。
- 定义数：`git grep "function parseArgv" develop -- plugin/scripts` = **5 处**（2 个 loose 副本 + 3 个域分发器；
  `cross-machine-verify.ts` 与 `packages/quay/src/fan-in/ff-merge.ts` 另算）→ 本分支 = **3 处**（只剩域分发器，
  loose 循环在本模块以 `parseStringRecordArgv` 存在）。
- 行为保持（可证伪控制）：把 `develop` 的两份旧函数体与新实现各在 **11 组 argv** 上执行
  （`--a=1` / `--a 1` / `--a` / 位置参数混入 / 重复键 / `--a=` / `--x=1=2` / `--a --b 1` / 等）
  ⇒ **三者输出逐字相同**（重复键后者胜、`--k=` 为空串、非 flag token 忽略）。
- finding 史（硬规则 12b）：同一对载体在 `.quay/routine-findings.jsonl` 被点名 **10 次**
  （`2026-09-28T10:43:31Z` p167/p177 起 → `2026-12-13T13:10:44Z` 本条）；此前每一轮只立案未修，本轮第一次收敛。
- 测试实跑：`plugin/test/argv-record-lib.test.mjs` **7/7**；`plugin/test/rework-predictors.test.mjs` **25/25**；
  `plugin/test/runtime-usage-inventory.test.mjs` **21 pass / 2 skip / 0 fail**（两条 skip 是既有的 opt-in 真宿主检查）；
  scoped 门 `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-parseargv-six-contracts --allow-thin`
  ⇒ **exit 0，tests 391 / pass 388 / fail 0 / skipped 3**。
- 能力目录：`plugin/scripts/capability-catalog-declarations.json` 六个表各加一条
  （QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER），renderer exit 0，**461 条**（含本模块）。
- 目录扫描族完备性：本测试自己 `readdirSync` 扫仓库目录，已登记进
  `plugin/scripts/scan-scope-declarations.json` 的 `plugin/scripts/` 作用域；`--scan-scope-audit` 仍报
  `unclassified: 1` = `plugin/test/ac979-carrier-measurement-witness.test.mjs`（2026-12-13 新引入的 goals/ 扫描者，
  **develop 既有红**，不属本任务的改动面；未在本任务里顺手改判据）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `parseargv-six-contracts`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置 —— 复核=属实（见「处置」的指纹 2→1、定义 5→3）；处置=**修掉**（抽到 `plugin/scripts/argv-record-lib.ts` 唯一实现，两处 import，四个域分发器未动）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 结论=**修掉**；可核读数：指纹载体 develop=2 → 分支=1；旧/新实现 11 组 argv 输出逐字相同；守卫测试 7/7、两载体既有测试 25/25 与 21 pass/2 skip/0 fail；scoped 门 exit 0（391/388/0/3）。

## DoD
- [x] 上面的判据实跑通过 —— scoped 门 exit 0（tests 391 / pass 388 / fail 0 / skipped 3，48s）；守卫 + 两载体单测全绿；指纹与定义数读数均可复跑。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 修复由 worker 派发链执行（worktree `quay-worktrees/gap-routine-semantic-dedup-scan-parseargv-six-contracts`，分支 `task/gap-routine-semantic-dedup-scan-parseargv-six-contracts`）；例程探针只往 `.quay/routine-findings.jsonl` 写 finding 并机械立案，未执行任何修复，也未改任何判据。

## ADR-007 暗轴
该轴仍暗,理由:本次只是把 plugin/scripts 内同一个字符串记录型 argv 扫描循环收敛为一份（新 argv-record-lib.ts + 两处 import），未新增跨层/跨包依赖边（plugin 层仍不 import packages/），故无新增 L_D/L_G 读数；archguard 未跑。

## Touches
- `plugin/scripts/rework-predictors.ts`
- `plugin/scripts/runtime-usage-inventory.ts`
- `plugin/scripts/argv-record-lib.ts`
- `plugin/test/argv-record-lib.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/scripts/codex-plugin-package.ts`
- `plugin/scripts/cross-machine-verify.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `packages/quay/src/fan-in/ff-merge.ts`
- `tasks/gap-routine-semantic-dedup-scan-parseargv-six-contracts.md`
