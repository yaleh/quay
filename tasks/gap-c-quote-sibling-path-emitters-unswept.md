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

## Acceptance Criteria
- [ ] 上述 6 个调用点全部带 `-c core.quotepath=false`（或该文件统一改用 `-z` 并由调用方 split；同一文件内口径必须一致）；改动只增 git 实参、不改判定逻辑：提交正文逐文件列出改动行数，`git diff <base>...HEAD -- <六个文件>` 的删除行数为 0。
- [ ] 逐点夹具正控：临时 git 仓库提交非 ASCII 路径（`tasks/任务-甲.md`、`goals/目标-乙.md`），六个消费者各返回原样路径——`landingTimes` / `readFilers` / `loadFilingTimes` 的 key 含该 basename，`listGapTaskIds` / `buildFilingIndex` / `findFixCommits` 不再把它当非任务文件，`checked-in-write-check` 与 `check-set-after-change-check --changed` 的变更集含原样路径；输出里不含 `"` 或 `\346`。六条全绿。
- [ ] 负控制：把六处实参一次性去掉重跑同一夹具 ⇒ 六条全部变红；恢复后六条全绿。两次输出贴进 `## Evidence`。
- [ ] 兄弟扫描留痕：提交正文贴出「本仓 live 的路径型 git 调用点清单 + 每点是否已带 quotepath」，未带者逐条给出无害理由（同 ## Finding 的两条）或不留任何未带者。

## Definition of Done
- [ ] 修复已落地到 develop（`git merge-base --is-ancestor <fix-commit> develop` 为真），新增夹具测试在 `plugin/test/` 下可独立复跑（`node --experimental-strip-types --test <新测试文件>` 全绿）。
- [ ] 负控制读数（删掉 quotepath 后六条变红的那次实跑，含每条失败输出首行）写进任务体 `## Evidence`。
- [ ] `bash scripts/test.sh --for-task gap-c-quote-sibling-path-emitters-unswept --allow-thin` 绿；anti-drift Touches 无越界（改动全部在 ## Touches 内）。
- [ ] 任务体新增 `## 已知残留` 段：列出仍不带 quotepath 且确有无害理由的调用点（带理由），或明确写「无」。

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
- `tasks/gap-c-quote-sibling-path-emitters-unswept.md`