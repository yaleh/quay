---
id: gap-routine-semantic-dedup-scan-i18n-label-accessor-x12
title: "semantic-dedup-scan: Twelve copies of the same hasOwnProperty-lookup +
  throw-on-unknown-key + fillLabel body; only the dictionary constant and the
  noun in the error string differ, "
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
Twelve copies of the same hasOwnProperty-lookup + throw-on-unknown-key + fillLabel body; only the dictionary constant and the noun in the error string differ, and the separate per-page dictionaries are the intended split.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|i18n-label-accessor-x12`
- 观测符号：`architectureLabel`、`boardLabel`、`dashboardLabel`、`docTaskLabel`、`gitHistoryLabel`、`goalLabel`、`liveLabel`、`managerLabel`、`needsHumanLabel`、`sessionLabel`、`systemLabel`、`testsLabel`
- 涉及文件：
- `packages/quay/src/serve/view/i18n/architecture.ts:137`
- `packages/quay/src/serve/view/i18n/board.ts:199`
- `packages/quay/src/serve/view/i18n/dashboard.ts:240`
- `packages/quay/src/serve/view/i18n/doc-task.ts:119`
- `packages/quay/src/serve/view/i18n/git-history.ts:168`
- `packages/quay/src/serve/view/i18n/goal.ts:212`
- `packages/quay/src/serve/view/i18n/live.ts:154`
- `packages/quay/src/serve/view/i18n/manager.ts:159`
- `packages/quay/src/serve/view/i18n/needs-human.ts:102`
- `packages/quay/src/serve/view/i18n/sessions.ts:223`
- `packages/quay/src/serve/view/i18n/system.ts:115`
- `packages/quay/src/serve/view/i18n/tests.ts:224`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract makeLabelAccessor(LABELS, noun) in i18n/ and keep each module's typed dictionary as the one-line binding

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|i18n-label-accessor-x12` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `i18n-label-accessor-x12`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
  - 处置方式 = **修掉（extract）**，不是「已有机制在管」。提交 `32978e9b6`（分支 `task/gap-routine-semantic-dedup-scan-i18n-label-accessor-x12`）。
  - 机制落点：新增 `packages/quay/src/serve/view/i18n/accessor.ts` 的 `makeLabelAccessor(labels, noun)` —— 全仓唯一一处 `hasOwnProperty` 守卫 + 未知键 THROW + `fillLabel` 调用；12 个 per-page 取词函数各成为**一行绑定**，各自 typed 字典仍留在原模块（Finding 认作 intended split 的 page 切分未动）。
  - 计数（同一谓词、前后对照、可复跑）：谓词 = 同一 `.ts` 内同时出现 `hasOwnProperty.call(<大写>_LABELS, key)` 与 `return fillLabel(entry[lang]`。`develop` 侧（`git show develop:<file>` 逐文件判定）命中 **12** 个文件 ⇒ 本分支工作树命中 **0**；`makeLabelAccessor(` 绑定 **13** 处（12 + `chromeLabel`）。
  - 硬规则 5b 扫尾（同一载体的其它实例，不只看被报出来的 12 个）：同目录 `i18n/chrome.ts:504` 的 `chromeLabel` 携带同一段 body（差异仅：开放 `string` 键、`entry[lang]` 直取、无插值），**一并**改为绑定；共享 chrome 行无 `{name}` 占位 ⇒ 插值臂空转，导出名/签名/错误文案不变。扫尾读数：`grep -rl "dictionary has no label for it" packages/quay/src/serve/view/i18n/` 由 **13 → 2** 个文件，其中残留的 `chrome.ts` 命中是 `navLabel`（`isNavKey` 守卫、无插值）——**不同机制，维持原样并在此留名**，⛔ 未静默略过。
  - 对外契约逐字不变：12 个导出名、`(key, lang?, params?)` 签名、错误文案 `serve-i18n: unknown <noun> key … — the dictionary has no label for it`；测试的 `/unknown <noun> key/` 断言仍命中（含 chrome 的 `/unknown chrome key/`）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 结论 = 修掉。`git show --stat 32978e9b6` = **14 files changed, 114 insertions(+), 193 deletions(-)**（净 −79 行）。
  - `npx tsc --noEmit -p packages/quay` exit **0**（本 worktree，改动后）。
  - 12 个 i18n 测试文件共 **179** 条全绿：`serve-board-body-i18n` 11 + 批次一 55（`serve-i18n`/`serve-dashboard-body-i18n`/`serve-architecture-body-i18n`/`serve-doc-tasks-residual-i18n`/`serve-git-history-body-i18n`）+ 批次二 86（goal/live/manager/needs-human/sessions/system/tests）+ `serve-i18n`/`serve-lang-switcher`/`serve-board` 27。
  - scoped 门（fan-in 同一入口）：`bash <WT>/scripts/test.sh --for-task gap-routine-semantic-dedup-scan-i18n-label-accessor-x12 --allow-thin` exit **0**；`worker-driver.ts --verify-run` classification=**green**（wallMs≈55s）、`--verify-rerun` state=`nothing-to-rerun`。
  - `registry-bare-filename-scan.ts --check --root <WT>` exit **0**（PASS，after=15）。

## DoD
- [x] 上面的判据实跑通过
  - 见 AC1/AC2 的逐条读数：tsc exit 0 / 179 条测试全绿 / scoped 门 exit 0 / verify-run green / registry 扫描 exit 0 / anti-drift 的两处提示已通过把新文件写进 `## Touches` 消除。
  - 本分支已 `git merge develop` 合入（合并提交 `2177b19af`，无冲突）。
- L_G archguard: cycles=0, directory-scc=0 — `archguard-runner.ts --root <WT>` exit 0，六个 scope 全 `evaluated=true`（src entities=1741 / scripts entities=6233），`directoryCycleCount=0`、`entitySccCount=0`，读数取自本任务改动之后重跑。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 探针只写 finding 记录（`.quay/routine-findings.jsonl:5190`，kind=finding）；源码改动、构建、scoped 门与提交全部由本 worker 会话（派发链）执行，探针侧未改树。

## Touches
- `packages/quay/src/serve/view/i18n/accessor.ts`
- `packages/quay/src/serve/view/i18n/architecture.ts`
- `packages/quay/src/serve/view/i18n/board.ts`
- `packages/quay/src/serve/view/i18n/chrome.ts`
- `packages/quay/src/serve/view/i18n/dashboard.ts`
- `packages/quay/src/serve/view/i18n/doc-task.ts`
- `packages/quay/src/serve/view/i18n/git-history.ts`
- `packages/quay/src/serve/view/i18n/goal.ts`
- `packages/quay/src/serve/view/i18n/live.ts`
- `packages/quay/src/serve/view/i18n/manager.ts`
- `packages/quay/src/serve/view/i18n/needs-human.ts`
- `packages/quay/src/serve/view/i18n/sessions.ts`
- `packages/quay/src/serve/view/i18n/system.ts`
- `packages/quay/src/serve/view/i18n/tests.ts`
- `tasks/gap-routine-semantic-dedup-scan-i18n-label-accessor-x12.md`
