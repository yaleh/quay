---
id: gap-cross-project-dogfood-quay-self-usage-c1-naaczr
title: "[cross-project dogfood] instrument-decay-check.ts hardcodes a
  catch-up-develop reason claiming 'goal-merge 执行 0 次' although the carrier it…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-3271830-1796676086612-naaczr` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: instrument-decay-check.ts hardcodes a catch-up-develop reason claiming 'goal-merge 执行 0 次' although the carrier it reads has 845 goal-merge records — the instrument emits false evidence.

**Quay-side components**: `plugin/scripts/instrument-decay-check.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/instrument-decay-check.ts:507` — "最后一次 goal 落地 2026-10-10T19:27:53Z 之后 goal-merge 执行 0 次、当前不存在 goal/* 分支 ⇒ 输入不存在。"
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:42` — 载体里 `kind:"goal-merge"` 有 **845** 条、末条 `2026-10-30T00:22:04.943Z`（GOAL-912）——goal-merge 确实执行过

- round: `cpd-3271830-1796676086612-naaczr` (record `cross-project-dogfood@cpd-3271830-1796676086612-naaczr::c1`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Result
**Claim 成立，已修。** 复现（Quay 自己的树，不是 source project 的）：

- 旧 reason 逐字存在于 `git show develop:plugin/scripts/instrument-decay-check.ts`（`catch-up-develop` 的 `rare-by-design` 理由）。
- 同一份载体 `.quay/fan-in-step-trace.jsonl`：总 29396 行，`kind:"goal-merge"` **845** 条，末条 `2026-10-30T00:22:04.943Z`；以旧文自己给的边界 `2026-10-10T19:27:53Z` 计，其后仍有 **549** 条 ⇒「执行 0 次」是假读数。
- 更深一层：这个**量本身也不是**本步的输入。`goal-merge` 是 goal→develop 并入；`catch-up-develop` 的输入是**任务落回 `goal/<GOAL>` 分支**（`worker-fan-in.ts` 的 `if (mergeTarget !== "develop")`），该事件不写 `goal-merge`。旧文用一个无关量「证明」输入不存在。
- 实测当前输入确实不存在，但证据是另一个直接量：本地与远端 `goal/*` ref 均为 **0**（13 个 `branch: true` 的 GOAL 全部 achieved/retired，无 active）。`resolveTaskMergeTargetDetail`（`worker-driver.ts`）的最后一环正是该 ref 存在性，缺它一律 fail-safe 落 `develop`。

**修法**：把 `catch-up-develop` 从 `rare-by-design`（散文）改为 `conditional-on-input` + `CATCH_UP_DEVELOP_CONDITION_CMD`，条件读两个活量：① 窗口（本组末次写入之后）内 ≥1 条 `merge-develop`（loop 真在落地；零尝试 ⇒ 不豁免，空转真值不是测量）；② `git branch --list 'goal/*'` 成功执行且为 0 条（读不懂 ⇒ 不豁免，硬规则 3b）。出现任一 `goal/*` ref ⇒ 条件失效 ⇒ 本组回到 `decayed[]`。reason 不再携带任何冻结计数。

**在 Quay 自己的树上验证**（`--root /data/home/yale/work/quay --carrier fan-in-step-trace.jsonl`）：
- 修前：`decayedCount=8, adjudicatedCount=0`，`catch-up-develop` 的 detail 是 `adjudication expired at 2026-11-22T00:00:00.000Z`。
- 修后：`decayedCount=7, adjudicatedCount=1`，`catch-up-develop` = `explained-absent`，`condition.exitCode=0`；其余 7 组（baseline-red-exempt / suite-recovery-* / develop-red-set）照旧报腐烂，未被这次改动掩盖。

**判据**：`plugin/test/instrument-decay-check.test.mjs` 80/80 通过，新增 4 条钉住修法本身——reason 不得再出现冻结计数/数字；正控制（零 goal ref + 仍在落地 ⇒ exit 0）；负控制（造一条 `goal/GOAL-999` ref ⇒ exit 1 且回到 `decayed[]`）；负控制（窗口内零次落地 ⇒ exit 1）。另把 `tmpDir` 夹具初始化成空 git 仓库，使「不是仓库」不会被误读成裁定失效。

该轴仍暗,理由:本切片只改一条裁定的证据形态（散文读数 → 活的 ref 条件），不新增模块或依赖边，无架构面可测。

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Touches
- `plugin/scripts/instrument-decay-check.ts`
- `plugin/test/instrument-decay-check.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-naaczr.md`
