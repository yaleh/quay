---
id: gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts
title: "semantic-dedup-scan: Besides the canonical git-runner.ts:51, 14 local
  'git' wrappers re-implement the same spawnSync git invocation with per-file
  folds (127/1/-1/throw, quotepath o"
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
Besides the canonical git-runner.ts:51, 14 local 'git' wrappers re-implement the same spawnSync git invocation with per-file folds (127/1/-1/throw, quotepath o

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`git`
- 涉及文件：
- `plugin/scripts/git-runner.ts:51`
- `plugin/scripts/conflict-resolution-rules.ts:217`
- `plugin/scripts/defect-latency-pair.ts:141`
- `plugin/scripts/dev-stats-collect.ts:113`
- `plugin/scripts/direct-to-develop-bypass-check.ts:915`
- `plugin/scripts/freshness-producer-coverage-check.ts:418`
- `plugin/scripts/gate-script-base.ts:1109`
- `plugin/scripts/goal-driver.ts:647`
- `plugin/scripts/integration-batch-merge.ts:284`
- `plugin/scripts/phase-declare.ts:187`
- `plugin/scripts/test-group-downgrade-check.ts:88`
- `packages/quay/src/core/branch-model.ts:80`
- `packages/quay/src/fan-in/ff-merge.ts:118`
- `packages/quay/src/goal-merge.ts:72`
- `packages/quay/src/init/delivery-surface.ts:585`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Disposition
**结论：修掉（converged）。⛔ 不是「已注意到」，也不是「已有机制在管」。**

改前：共享 runner 只被 release-*/test-* 的 7 个调用方使用；finding 点名的 14 个模块各自持有一份
`spawnSync("git", ["-C", root, …])` 壳，折叠各异（`127` / `1` / `-1` / throw），quotepath 各自开关。

改后（提交 `1fe244283`）：
- **plugin 层 10 个载体**改为 `import { git as runGit } from "./git-runner.ts"`；本地只剩各自的折叠。
  折叠**故意留在调用点**：fail-open（`already-merged`）与 fail-closed（分支变更）的方向因调用点而异，
  把任一折叠下沉进库会让库替所有调用方选一种失败语义（与 `ancestry` / `headExists` 同一纪律）。
- **Core 4 个载体**改为 `packages/quay/src/core/git-runner.ts`（新增）。Core 不能 import plugin 树
  （plugin/scripts 是 vendored/standalone，不在 `packages/quay` 模块图里），所以这是 `core/ancestry.ts`
  同样的「声明式两层层镜像」处置。叶放在 `core/` 使 `core/branch-model.ts` 的 import 仍是**同目录**、
  其余三个是**既有**的 `./core/…` / `../core/…` 边 ⇒ 零新增目录边。
- 共享 runner 的 `git()` 增加可选 `maxBuffer` / `timeout`，让原本抬过预算的调用点保留自己的策略
  （defect-latency-pair 512MB、dev-stats-collect 64MB、direct-to-develop 15s、branch-model 20s、goal-driver 读超时）。
- **唯一记录在案的例外**：`defect-latency-pair.ts` 的 `git cat-file --batch`（stdin 喂批量、按**字节长度**
  下标消费 Buffer）—— 文本 runner 的 `{status, stdout: string, stderr: string}` 表达不了。它被回归守卫
  **计数**（`DOCUMENTED_GIT_INVOCATIONS`）：该文件多一处、或任何别处出现一处，守卫判红。

判据（可跑，均已实跑）：

- `node --experimental-strip-types --test plugin/test/git-runner.test.mjs` → 24/24 通过；其中 6 条是本次收敛的守卫：
  「10 个 plugin 载体不再自己起 git（code 位置计数）」「每个 plugin 载体从 `./git-runner.ts` 取 runner」
  「4 个 Core 载体同样」「每个 Core 载体从 Core 叶取 runner」「两层 runner 都关 quotepath 且保留 never-ran=-1」
  「Core 叶真跑：非 ASCII 路径原样返回 / 非仓库目录返回非零 status 而不是抛或空成功」。
- 逐字守卫读数：plugin 载体 code 位置自起 git 次数 `10 个文件合计 11 → 1`（唯一例外）；
  Core 载体 `4 → 0`。守卫是**按位置**跑的（`buildNonCodeMask`），注释里提到 `spawnSync("git"` 不算命中。
- `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts --allow-thin`
  → `510/510`，`exit 0`（含 `worker-driver-resident-s07` 的变异夹具：它现在按**相对 import 闭包**复制模块，
  不再手抄依赖清单）。
- L_G archguard: cycles=0（maxScc=1, scope=`packages/quay/src`, generatedAt=2026-12-09T15:01:03.665Z）
  —— 「叶放在 core/ 不新增目录边」这个判断是可核的读数，不是断言。
- L_D: git-invocation-exits=14（每个载体仍恰好一处 git 出口；只是那处现在是共享 runner，新增出口数=0）。

**为什么不是「已有机制在管」**：改前没有任何机制阻止第 15 份壳出现（共享 runner 存在 ≠ 被使用）；
改后阻止它的是 `plugin/test/git-runner.test.mjs` 的位置化守卫——它**能被取下**（新增一处自起 git 即红）。

**落地补充（2026-12-10，全量 suite 红 → 修复）**：`gate-script-base.ts` 从共享 runner 取 git 之后，
它多了一条**已随行（shipped）**依赖边，于是 `develop-deliver-tgz.sh --selfcheck-transport-closure` 判红
（`IMPORT-UNSHIPPED: gate-script-base.ts imports ./git-runner.ts`）。修复三处，均在机制层：
① 把 `plugin/scripts/git-runner.ts` 加入 `transport_flat_files()`（它只 import `node:child_process`，flat 自足）；
② `transport_imports_of` 的识别从「仅双引号」改为「两种引号都认」，并把 sort 钉成 `LC_ALL=C`
—— 否则单引号 import 的文件在该扫描器里是**空 import 面**（`pipefail` 下甚至让整个 selfcheck 静默中止），
且 import-face 的**顺序**会随调用者的 LANG 变化（en_US.UTF-8 排序忽略标点）；
③ ①② 都在 `plugin/scripts/develop-deliver-tgz.sh`（本就在 sh-census 的 embedded 轴上）加了代码行 ⇒
按该棘轮的既定纪律做**一次 committed re-anchor** `6579 → 6580`（`plugin/sh-census-baseline.json`，
`_reanchorLog` 记录 +1 的逐字归因：`develop-deliver-tgz.sh` 2114 → 2115 code lines）。
逐字读数：`--selfcheck-transport-closure` → `PASS`（real set 10 flat / 0 violations）；
`develop-deliver-tgz-evidence-transport.test.mjs` 22/22；`sh-census-check --gate` → baseline == live reading。

## Requested action
extract - converge the 12 module-level plugin wrappers on git-runner.ts and give Core its own leaf accessor

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `git-wrapper-eight-contracts`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/git-runner.ts`
- `plugin/scripts/conflict-resolution-rules.ts`
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/scripts/freshness-producer-coverage-check.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/integration-batch-merge.ts`
- `plugin/scripts/phase-declare.ts`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/scripts/develop-deliver-tgz.sh`
- `plugin/sh-census-baseline.json`
- `packages/quay/src/core/git-runner.ts`
- `packages/quay/src/core/branch-model.ts`
- `packages/quay/src/fan-in/ff-merge.ts`
- `packages/quay/src/goal-merge.ts`
- `packages/quay/src/init/delivery-surface.ts`
- `plugin/test/git-runner.test.mjs`
- `plugin/test/worker-driver-resident-s07.test.mjs`
- `plugin/test/driver-cli.test.mjs`
- `plugin/test/develop-deliver-tgz-evidence-transport.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-git-wrapper-eight-contracts.md`

## Blocker

**2026-12-09T15:36:40.898Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: --selfcheck-transport-closure must exit 0:
- run_id：wk-prod-anchor
- session_id：e70067c0-4dc1-43f4-8d16-41e32757ff87
