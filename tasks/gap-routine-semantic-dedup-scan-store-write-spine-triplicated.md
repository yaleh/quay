---
id: gap-routine-semantic-dedup-scan-store-write-spine-triplicated
title: "semantic-dedup-scan: three ~45-line store writers repeat
  lock/read/merge-ownedKeys/order/commit/get; only the meta copy adds a
  commit-outcome stderr check, and the spine is not a s"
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
three ~45-line store writers repeat lock/read/merge-ownedKeys/order/commit/get; only the meta copy adds a commit-outcome stderr check, and the spine is not a shared accessor

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798631079045` · ts `2026-12-30T11:44:39.045Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|store-write-spine-triplicated`
- 观测符号：`write`
- 涉及文件：
- `packages/quay/src/core/adr-store.ts:193`
- `packages/quay/src/core/document-store.ts:132`
- `packages/quay/src/meta-store.ts:139`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|store-write-spine-triplicated` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T11:44:39.045Z

## 处置（disposition）
**结论：已修掉（extract 执行完毕）** —— ⛔ 不是「已注意到」，也不是「已有机制在管」。

### ① spine 抽成唯一 accessor
`packages/quay/src/core/frontmatter-store-base.ts` 新增 `writeCarrier(options)`，独占整条 spine：

gate id/status → `withFileLock` → `fileNameForId` → 读+parse → `apply(frontmatter, {existingFile, prevStatus})`
→ owned-key 排序（owned 先、reserved 后）→ 写盘 → action 推导（`create` / `status a→b` / `update`）→ commit → 读回。

三个 store 的 `write()` 只剩**每 kind 的 schema**（有序 `ownedKeys`、status/handler 默认值、slug fallback、
本 kind 的 parser 措辞）与**本 kind 的 commit 声明**（`commitKindFile(<dir>, file, id, action, <kind>)`）。
`commitKindFile` 的 per-kind 调用点被**故意保留在每个 store 文件里**：goals/AC-197 的五 kind 接线谓词
（依赖 `store-commit.ts` ∧ 出现一次调用）键在结构上，抽走调用点会让一条已 achieved 的 criterion 在真实树上失真
（⛔ 不为抽取去改那条判据，也不为让标识符复现而回填 per-kind 拷贝）。

### ② finding 的第二半（只有 meta 检查提交结局）在源头闭合
`packages/quay/src/core/store-commit.ts` 新增 `reportCommitFailure(outcome, storeLabel, id)` —— 唯一的一处
failed-commit stderr 行。判断移进共享 spine ⇒ 三个 kind 现在**都**报；`goal-store.ts` 的 write 与
`goal-store-supersede.ts` 的两处同字面量拷贝也改走同一 reporter。`committed` / `unchanged` / `not-in-git`
仍然**不写日志**（`unchanged` 是 commit-flood guard，`not-in-git` 是无 git 的测试根；把它们记成失败是同形的反向缺陷）。

### 证据（可核读数）
- spine 机制残留：`withFileLock(` / `Object.keys(frontmatter)` / `const action = !existingFile` 在
  adr-store.ts、document-store.ts、meta-store.ts 三文件合计 **0** 处；`frontmatter-store-base.ts` 各 **1** 处（`writeCarrier`）。
- 每 kind 只剩声明：`grep -n "commitKindFile("` → adr / document / meta 各 **1** 行。
- 失败提交字面量：`grep -rl "is not on any branch's history" packages/quay/src` → 仅 `store-commit.ts`
  （改前 5 处单记录拷贝）。`commitStoreBatch` 的批处理措辞（"files written to disk…"）属另一原语、未并入，仍在 `goal-store.ts` 一行。
- 新增 **11** 条测试（`packages/quay/test/frontmatter-store-base.test.mjs`），其中一条把 adr / document / meta
  **三个真实 store** 各自跑在**真实失败的 `git add`**（预置 `.git/index.lock`，无注入 seam、不改 git）上，
  逐 kind 断言 stderr 恰为一行 `<label>: commit of "<id>" failed — …`，并断言写盘记录仍在（上报 ≠ 丢弃）。
  撤掉共享上报即红（负控制）；只让 meta 上报同样即红 —— 本 finding 的不对称现在是被测量的。
- 实跑：`--test` 四 store 文件 73 pass；ac197/ac198/store-commit/adr-gate/document-gate 49 pass；
  ac197 fixture 单跑 7 pass（正控制，含 4 条具名 CAUSE 负臂）；依赖面 10 文件 76 pass；goal-store 107 pass。
- `tsc -p tsconfig.json --noEmit` exit 0。
- Effect Prediction 的复发性本身**尚不可判**：修复刚落地，`.quay/routine-findings.jsonl` 里同 concept_key 的
  后续记录只能等后续 routine 轮次（当前无后续记录 ≠ 已证不复发）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `store-write-spine-triplicated`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798631079045`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## 读数（ADR-007）
- L_G archguard: entityScc=0 directoryCycle=0 evaluated=1 scopes=6 verdict=PASS (archguard-runner exit 0)

六个 scope（src / scripts / quay-native-src / quay-github-src / quay-backlog-src / experiments-scripts）逐条
`evaluated=true entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true`，`PASS — no dependency cycles in any scope`。
本次抽取只把依赖边从「三份 per-kind 调用」收成「三份 per-kind 声明 + 一份共享 accessor」，未新增跨包边、未新增环 ——
读数与抽取后结构一致。

## Touches
- `packages/quay/src/core/adr-store.ts`
- `packages/quay/src/core/document-store.ts`
- `packages/quay/src/meta-store.ts`
- `packages/quay/src/core/frontmatter-store-base.ts`
- `packages/quay/src/core/store-commit.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-supersede.ts`
- `packages/quay/test/frontmatter-store-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-store-write-spine-triplicated.md`