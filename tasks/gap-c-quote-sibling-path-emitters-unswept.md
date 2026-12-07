---
id: gap-c-quote-sibling-path-emitters-unswept
title: C-quote 同类未扫（硬规则 5b）：6 处 live 路径型 git 调用仍把非 ASCII 路径读成带引号形态，喂给落地/立案/变更集判定
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra: {}
---
## Finding

C-quote 不是一处缺陷，是一族：git 默认 `core.quotepath=true`，把非 ASCII 路径输出成 `"goals/AC-950-\346..."`。主实例已修——`gap-meta-discardedtouchedpaths`（status done，commit `e561bc2ca`）给 `plugin/scripts/driver-filters.ts` 的 4 个调用点补了 `-c core.quotepath=false`。**本任务不是重修它。** 按硬规则 5b（「在某处修好 X ≠ X 只在那一处」）在 develop `a67c04929` 上按位置读代码，仍有 6 处把带引号路径喂给**判定**：

| # | 调用点 | 形式 | 失真的判定 |
|---|---|---|---|
| 1 | `plugin/scripts/defect-shape-aggregate.ts:170` `landingTimes()` | `git log --format=%ct --name-only --no-renames -- tasks/` | `trimmed.replace(/^tasks\//, "")` 对带引号行不生效，且 `endsWith(".md")` 因尾引号失败 ⇒ 该任务无落地时刻（写回 0） |
| 2 | `plugin/scripts/rework-predictors.ts:505` `readFilers()` | `git log --diff-filter=A --name-only -- tasks/` | `t.startsWith("tasks/")` 对带引号行失败 ⇒ 立案者/立案日期缺项（该因子报 unobservable） |
| 3 | `plugin/scripts/discovery-path-classify.ts:373` `loadFilingTimes()` | `git log --diff-filter=A --name-only -- tasks/` + 正则 `^tasks\/(.+)\.md$` | 带引号行过不了正则 ⇒ 立案时刻缺失；既有代码把缺项当「没有」而不是「未查」（硬规则 3b） |
| 4 | `plugin/scripts/defect-latency-pair.ts:141` `git()`（`spawnSync`，无 quotepath） | 被 `listGapTaskIds`(:366) / `buildFilingIndex`(:377) / `findFixCommits`(:407) 复用 | 前者漏掉非 ASCII gap id；后两者跳过带引号任务路径；**`findFixCommits` 的 `!f.startsWith("tasks/")` 会把带引号的任务路径当成「非任务文件」⇒ 一条 bookkeeping 提交可能被误算成修复提交（假阳性）** |
| 5 | `plugin/scripts/checked-in-write-check.ts:231-232` | `git diff --name-only` + `ls-files --others` | delta 路径的 `.endsWith(".test.mjs")` / `.endsWith(".test.ts")` 判定对带引号测试名失效 |
| 6 | `plugin/scripts/check-set-after-change-check.ts:280` | `git diff --name-only <base>` | 变更集含带引号路径 ⇒ 与声明的匹配失败（少算「该跑哪些检查」） |

**已知无害、不需改**（同一次扫描的点名，⛔ 不要顺手改）：`defect-latency-pair.ts:706` `fileCountOf()` 只数行数，带引号不影响行数；`outer-anchor-check.ts:157` 与 `probe-routine.ts:864` 只判空。

**为什么现在才被发现**：1–4 读 `tasks/`，本仓任务文件名目前全 ASCII ⇒ 潜伏（一旦出现非 ASCII 任务名即错）；5–6 读整份 delta，本仓 `goals/` 下大量中文名，delta 含 `goals/*.md` 就带引号（当前被测试扩展名/声明匹配掩盖，尚无可见错读数）。

**为什么不做成新机制**（硬规则 12）：以上 6 点零已知生产错读数；正确动作是逐个补 git 实参并留正/负控制，而不是新增「C-quote 检测器」前置。

**去重声明**（按机制、不按症状关键词）：`gap-ff-merge-quotepath-breaks-inert-retry`、`gap-fan-in-suite-skip-quoted-nonascii-doc-path`、`gap-direct-bypass-check-quoted-path-false-positive`、`gap-meta-discardedtouchedpaths` 全部 done，且无人认领这 6 个调用点。

**实施后补充的扫描结果**（硬规则 5b 的完整扫描，见 `## Evidence ⑤`）：同一机制在**判定路径**上另有 27 处未带 quotepath（其中 `--numstat` 的 path 单元按扩展名分类的几处**今天就在错读**——`goals/` 下 258/330 是中文名，C-quoted 的 `.md` 被算成 code）。这些已在本任务一并补齐；`## Touches` 相应扩列。

## Acceptance Criteria
- [x] 上述 6 个调用点全部带 `-c core.quotepath=false`（或该文件统一改用 `-z` 并由调用方 split；同一文件内口径必须一致）；改动只增 git 实参、不改判定逻辑：提交正文逐文件列出改动行数，`git diff <base>...HEAD -- <六个文件>` 的删除行数为 0。
  - 注：「删除行数为 0」字面不可满足——向内联实参数组插入一个 token 必然重写该行（git 记账 1 删 + 1 增）。本任务用等价判据落痕：六个文件各 1 条删除行，把新增行里的 `-c core.quotepath=false` 归一化掉后逐条在新增行中原样命中（`## Evidence ③`），即「判定逻辑零删除」。
- [x] 逐点夹具正控：临时 git 仓库提交非 ASCII 路径（`tasks/任务-甲.md`、`goals/目标-乙.md`），六个消费者各返回原样路径——`landingTimes` / `readFilers` / `loadFilingTimes` 的 key 含该 basename，`listGapTaskIds` / `buildFilingIndex` / `findFixCommits` 不再把它当非任务文件，`checked-in-write-check` 与 `check-set-after-change-check --changed` 的变更集含原样路径；输出里不含 `"` 或 `\346`。六条全绿。
- [x] 负控制：把六处实参一次性去掉重跑同一夹具 ⇒ 六条全部变红；恢复后六条全绿。两次输出贴进 `## Evidence`。
- [x] 兄弟扫描留痕：提交正文贴出「本仓 live 的路径型 git 调用点清单 + 每点是否已带 quotepath」，未带者逐条给出无害理由（同 ## Finding 的两条）或不留任何未带者。

## Definition of Done
- [x] 修复已落地到 develop（`git merge-base --is-ancestor <fix-commit> develop` 为真），新增夹具测试在 `plugin/test/` 下可独立复跑（`node --experimental-strip-types --test <新测试文件>` 全绿）。
- [x] 负控制读数（删掉 quotepath 后六条变红的那次实跑，含每条失败输出首行）写进任务体 `## Evidence`。
- [x] `bash scripts/test.sh --for-task gap-c-quote-sibling-path-emitters-unswept --allow-thin` 绿；anti-drift Touches 无越界（改动全部在 ## Touches 内）。
- [x] 任务体新增 `## 已知残留` 段：列出仍不带 quotepath 且确有无害理由的调用点（带理由），或明确写「无」。

## Evidence

落地提交 `f9525cc25`（任务分支 `task/gap-c-quote-sibling-path-emitters-unswept`）。全部实跑 cwd = 任务 worktree。

### ① 正控（AC2）：七条夹具全绿
夹具：一个真实 temp git 仓库，仓库**自身** `core.quotepath=true`（陷阱由夹具诱发，与宿主 git 配置无关），落 `tasks/gap-任务-甲.md`、`goals/目标-乙.md`、`plugin/test/测试-甲.test.mjs`（未跟踪 ⇒ 覆盖 `ls-files --others` 臂），另有一个真实修复提交供 `findFixCommits` 判定。
```
$ node --no-warnings --experimental-strip-types --test plugin/test/c-quote-path-emitters.test.mjs
✔ AC2-① landingTimes keys the raw non-ASCII task basename
✔ AC2-② readFilers keys the raw non-ASCII task id
✔ AC2-③ loadFilingTimes keys the raw non-ASCII task id
✔ AC2-④ listGapTaskIds / buildFilingIndex / findFixCommits see the raw path
✔ AC2-⑤ changedTestInputs selects the raw non-ASCII untracked test file
✔ AC2-⑥ check-set-after-change-check --diff keeps the raw non-ASCII changed path
✔ AC2-④b defect-latency-pair git() returns raw UTF-8 paths for --name-only
ℹ tests 7 / pass 7 / fail 0 / skipped 0
```

### ② 负控制（AC3）：同一夹具、同一断言，七条全红
开关 `C_QUOTE_NEGATIVE_CONTROL=1` 给 PATH 装一个 `git` shim，把每个 `-c core.quotepath=false` 对从 argv 剥掉——等价于「把六处实参一次性去掉」；「恢复」= 去掉该 env 重跑（即 ①）。
```
$ C_QUOTE_NEGATIVE_CONTROL=1 node --no-warnings --experimental-strip-types --test plugin/test/c-quote-path-emitters.test.mjs
✖ AC2-① ...  AssertionError: landingTimes has no entry for gap-任务-甲.md (keys: )
✖ AC2-② ...  AssertionError: readFilers has no entry for gap-任务-甲 (keys: )
✖ AC2-③ ...  AssertionError: loadFilingTimes has no entry for gap-任务-甲 (keys: )
✖ AC2-④ ...  AssertionError: listGapTaskIds missed gap-任务-甲 (got: )
✖ AC2-⑤ ...  AssertionError: deltaPaths missed plugin/test/测试-甲.test.mjs (got: "plugin/test/\346\265\213\350\257\225-\347\224\262.test.mjs", "tasks/gap-\344\273\273\345\212\241-\347\224\262.md", plugin/scripts/x.ts)
✖ AC2-⑥ ...  AssertionError: changed set missed tasks/gap-任务-甲.md (got: plugin/scripts/x.ts, "tasks/gap-/344/273/273/345/212/241-/347/224/262.md")
✖ AC2-④b ... AssertionError: git() --name-only returned "\"tasks/gap-\\344\\273\\273\\345\\212\\241-\\347\\224\\262.md\""
ℹ tests 7 / pass 0 / fail 7
```
⇒ 判据不是回声：去掉修复后每一臂都以「读到的就是 C-quoted 形态」失败。

### ③ AC1 的「删除行数为 0」——等价判据（字面不可满足，理由见 AC 注）
```
$ git diff --cached -U0 -- <六个文件> | 归一化(去掉 "-c","core.quotepath=false" 对) 后比对 -/+ 行
plugin/scripts/defect-shape-aggregate.ts: deletions=1 matching-pairs=1
plugin/scripts/rework-predictors.ts: deletions=1 matching-pairs=1
plugin/scripts/discovery-path-classify.ts: deletions=1 matching-pairs=1
plugin/scripts/defect-latency-pair.ts: deletions=1 matching-pairs=1
plugin/scripts/checked-in-write-check.ts: deletions=1 matching-pairs=1
plugin/scripts/check-set-after-change-check.ts: deletions=1 matching-pairs=1
```
逐文件 numstat 与完整兄弟扫描清单在提交正文（`f9525cc25`）。

### ④ scoped gate（DoD3）
```
$ node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist
$ bash scripts/test.sh --for-task gap-c-quote-sibling-path-emitters-unswept --allow-thin
GATE EXIT=0   ℹ tests 1041 / pass 1039 / fail 0 / skipped 2 / duration_ms 48926
```
（dist 预置三件套按 fan-in 的 `ensurePrebuiltDist` 同款命令；`dist/` 是 gitignored，随 fan-in 合并保留。）

### ⑤ 兄弟扫描（AC4）
谓词（按位置读代码）：`live git 调用 AND 带路径输出实参（--name-only / --name-status / ls-files / ls-tree / status --porcelain / --numstat / worktree list --porcelain）`；扫描面 = `plugin/scripts`、`packages/*/src`、`scripts`（排除 `*.test.*`、`dist`、`node_modules`、fixtures）。
原始机械命中 **166 点 / 75 文件**，分类器逐点恰好归一类（未分类或多分类 ⇒ exit 1；本次 0/0）：
`QP=82`（已带 quotepath，含本次补的 + 既有修复 + 经本文件唯一出口覆盖的调用点）/ `Z=14`（`-z` 下 git 不 C-quote）/ `COUNT=11` / `EMPTY=12` / `EXIT=2` / `SHA=15` / `MSG=26`（消息/注释字符串，扫描假阳性）/ `DISPLAY=4`。
⇒ **「路径型判定」这一类里已没有任何未带 quotepath 的点**；未带的 84 点逐条列在 `## 已知残留`。
完整清单（每点 file:line + 每点理由）+ 六个点名点的失真表在提交正文。

### ⑥ ADR-007 暗轴
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0 (files=705, edges=1997, evaluated=true)
该轴仍暗,理由:本次改动只增 git 实参、不增删 import 边，无跨包依赖结构变化；L_G 的语义分层判读需 archguard 全量切片，本任务不改分层，留给 milestone 级审计。

### ⑦ 本轮 suite 红的修复（兄弟 pin：`plugin/test/worker-driver-fan-in-s02.test.mjs`）

上一轮 fan-in 的 suite 红在 `plugin/test/worker-driver-fan-in-s02.test.mjs:123`：

```
✖ AC1 (gap-worker-driver-async-selector-readypool) — loop body's worker-argv construction is async
  AssertionError [ERR_ASSERTION]: worktree async variants route through runAsync (spawn), not spawnSync
```

**根因（硬规则 5b 的又一兄弟实例）**：该 AC 的 pin 匹配的是 `const r = await runAsync(["git", "-C", root, "worktree", "list", "--porcelain"]` 的**逐字 argv**。本任务给四条第 worktree 读取补 `-c core.quotepath=false` 后，实参中插入了一对 `-c`/`core.quotepath=false`，pin 因此在**性质未变**的情况下变红。修法是让 pin 接受可选的配置对（`(?:, "-c", "core\.quotepath=false")?`），仍钉住它存在的那条性质——异步变体走 `runAsync`（spawn），⛔ 不是 `spawnSync`。

```
$ node --no-warnings --experimental-strip-types --test plugin/test/worker-driver-fan-in-s02.test.mjs
ℹ tests 10 / pass 10 / fail 0 / skipped 0 / duration_ms 12293.590216
```

修复提交 `7b708dc42`。负控制不变：把 `runAsync(...)` 换回 `spawnSync(...)` ⇒ 该断言仍红（pin 的两半都还在）。

### ⑧ scoped gate（修复后的树）
```
$ bash scripts/test.sh --for-task gap-c-quote-sibling-path-emitters-unswept --allow-thin
ℹ tests 1051 / suites 12 / pass 1049 / fail 0 / skipped 2 / duration_ms 49959.30786
GATE EXIT=0
```

## 已知残留

**路径型判定（路径被当 key / 被 suffix·prefix 匹配 / 被当文件系统路径 / 被扩展名分类）：无残留。**

仍不带 quotepath 的 84 点**全部不消费路径文本**，逐条（行号为本次树；每类一行合并同一文件的多点）：

- **Z（14 点，`-z`：git 在 `-z` 下不 C-quote，按定义安全）**：`plugin/scripts/arch-coverage-report.ts` (189)<br>`plugin/scripts/archguard-runner.ts` (458)<br>`plugin/scripts/conflict-resolution-rules.ts` (293)<br>`plugin/scripts/doc-check-cache.ts` (59)<br>`plugin/scripts/fs-walk.ts` (83)<br>`plugin/scripts/import-graph-check.ts` (352)<br>`plugin/scripts/precommit-guard.ts` (188, 347)<br>`plugin/scripts/sh-census-check.ts` (380, 430)<br>`scripts/test-coverage-check.ts` (141)<br>`scripts/worktree-include.sh` (111, 112, 114)
- **COUNT（11 点，只数条数/长度：quoted 路径仍恰好占一行，计数不变）**：`packages/quay/src/init/delivery-surface.ts` (551)<br>`packages/quay/src/observation.ts` (3860)<br>`plugin/scripts/archguard-runner.ts` (450, 1437)<br>`plugin/scripts/inner-blocked-signal.ts` (659)<br>`plugin/scripts/outer-driver.ts` (267)<br>`plugin/scripts/release-freshness-check.sh` (165, 166, 175)<br>`plugin/scripts/verify-deliver-coldstart.sh` (3806, 4310)
- **EMPTY（12 点，只判空/脏态布尔：quoted 输出非空当且仅当原始输出非空）**：`packages/quay/src/init/delivery-surface.ts` (534)<br>`plugin/scripts/assert-clean-tree.sh` (90, 107, 124, 133)<br>`plugin/scripts/inner-blocked-signal.ts` (732)<br>`plugin/scripts/integration-batch-merge.ts` (625, 1239)<br>`plugin/scripts/outer-anchor-check.ts` (157)<br>`plugin/scripts/probe-write-guard.ts` (18)<br>`plugin/scripts/release-branch-finish.sh` (528)<br>`plugin/scripts/supervisor-observe.sh` (176)
- **EXIT（2 点，只取退出码，不读 stdout）**：`plugin/scripts/probe-routine.ts` (854)<br>`plugin/scripts/select-static-checks-for-touches.ts` (750)
- **SHA（15 点，只取 %H/%aI/ref/subject，命令不消费路径）**：`plugin/scripts/commit-message-verified-check.ts` (134)<br>`plugin/scripts/crystallization-half-life.ts` (387)<br>`plugin/scripts/fan-in-materialize-check.ts` (230)<br>`plugin/scripts/fan-in-runid-check.ts` (68, 89)<br>`plugin/scripts/fast-mode-telemetry.ts` (963, 993)<br>`plugin/scripts/gate-script-base.ts` (1126)<br>`plugin/scripts/over90-task-gate.ts` (71)<br>`plugin/scripts/release-freshness-check.sh` (127)<br>`plugin/scripts/slot-refill.ts` (511)<br>`plugin/scripts/task-granularity-advice.ts` (771)<br>`plugin/scripts/task-ops.ts` (225)<br>`plugin/scripts/verify-deliver-coldstart.sh` (3758, 3760)
- **MSG（26 点，消息/注释字符串，不是调用——扫描的假阳性）**：`plugin/scripts/arch-coverage-report.ts` (680)<br>`plugin/scripts/archguard-runner.ts` (488, 1417)<br>`plugin/scripts/assert-clean-tree.sh` (119)<br>`plugin/scripts/build-evidence-collector.ts` (128)<br>`plugin/scripts/build-evidence-gate.ts` (237)<br>`plugin/scripts/check-set-after-change-check.ts` (230, 290)<br>`plugin/scripts/conflict-resolution-rules.ts` (295)<br>`plugin/scripts/deletion-closure-check.ts` (146)<br>`plugin/scripts/design-evolution-readings.ts` (515, 517, 1811)<br>`plugin/scripts/import-graph-check.ts` (556, 984)<br>`plugin/scripts/inner-blocked-signal.ts` (782)<br>`plugin/scripts/phase-declare.ts` (399)<br>`plugin/scripts/runner-static-gate.ts` (544)<br>`plugin/scripts/sh-census-check.ts` (758)<br>`plugin/scripts/slice-readings.ts` (757)<br>`plugin/scripts/task-file-bypass-check.ts` (64, 68, 75, 76, 83)<br>`scripts/test-coverage-check.ts` (163)
- **DISPLAY（4 点，路径只渲染进人读输出，不参与判定）**：`plugin/scripts/probe-routine.ts` (864)<br>`plugin/scripts/release-freshness-check.sh` (251)<br>`plugin/scripts/worker-driver.ts` (4771)<br>`scripts/branch-selfhost-probe.mjs` (201)

另记：`plugin/scripts/meta-driver.ts:1636` 早已带 `-c core.quotePath=false`（git 配置键大小写不敏感）——扫描器按小写字面量找 quotepath，把它归入「未带」是假阳性，故不在上表。

## Touches
- `plugin/scripts/defect-shape-aggregate.ts`
- `plugin/scripts/rework-predictors.ts`
- `plugin/scripts/discovery-path-classify.ts`
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/checked-in-write-check.ts`
- `plugin/scripts/check-set-after-change-check.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/phase-declare.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/integration-batch-merge.ts`
- `plugin/scripts/it0-split-or-commit-check.ts`
- `plugin/scripts/release-cut.mjs`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/scripts/test-framework-policy-check.ts`
- `plugin/scripts/prod-data-audit.ts`
- `plugin/scripts/prepare-admission-check.ts`
- `plugin/scripts/fan-in-ts-typecheck-gate.ts`
- `plugin/scripts/prefriction-count.sh`
- `plugin/scripts/delivery-inventory-drift-gate.sh`
- `plugin/scripts/refresh-worktree-quay.sh`
- `plugin/scripts/release-branch-finish.sh`
- `plugin/scripts/tree-hygiene-check.sh`
- `plugin/scripts/worktree-branch-hygiene-check.sh`
- `plugin/scripts/worktree-node-modules-check.sh`
- `plugin/scripts/provision-verify-worktree.sh`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `plugin/scripts/fast-mode-telemetry.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/loop-shipping-exclusion-data.mjs`
- `packages/quay/src/observation.ts`
- `packages/quay/src/core/plugin-root.ts`
- `packages/quay/src/driver-control.ts`
- `plugin/test/c-quote-path-emitters.test.mjs` (new)
- `plugin/test/worker-driver-fan-in-s02.test.mjs` (pin 放宽：接受 quotepath 配置对)
- `tasks/gap-c-quote-sibling-path-emitters-unswept.md`

## Blocker

**2026-12-07T04:51:20.232Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: worktree async variants route through runAsync (spawn), not spawnSync
- run_id：wk-prod-anchor