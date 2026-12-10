---
id: gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist
title: fan-in 的 baseline-red A/B 基线 worktree 不建 dist，既存红永远无法被豁免
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

`baseline-red`（既存红 A/B）在基线树上跑不起来 ⇒ **既存红永远无法被豁免**。

- `plugin/scripts/worker-fan-in.ts`（约 3518 行）用 `git worktree add --detach <mergeTarget>` 建 `.baseline-red-<task>-<runId>`，再用 `dispatch-worktree-setup.sh` provision；该脚本头注释第 40 行明写 **"No dist build"**，只复制 `.quay/config.yml` 与已存在的 `plugin/vendor/*/dist`，不建 `packages/*/dist`。
- 任务侧 worktree 在 fan-in step 5.7 调 `ensurePrebuiltDist`（`worker-fan-in.ts:3172`），**基线侧没有对应调用**。
- 于是基线 `scripts/test.sh` 以 `PREBUILT_DIST_MISSING` + `# tests 0` + exit 3 结束，没有失败签名行；`worker-fan-in.ts`（约 3626 行）因此返回 `notEvaluated("baseline-side-signatures-unevaluable")`（"exit 0 且无失败行 = 干净" 那条臂要求 exit 0）。`.quay/develop-red-set.json` 停在 `state:"not-evaluated"`。

2026-12-10 12:18–13:01 的实测代价：`goals/AC-954` 先激活、探针文件后落地，造成一条树级既存红；四个无关任务各跑一遍全量 suite（~5 min）+ rerun + baseline，全部 exited-not-landed。三小时内每一份 `fan-in-suite-*~baseline-*.log`（12:27 / 13:02 / 13:41 / 14:17 / 14:18）都以 `PREBUILT_DIST_MISSING` 结束。这不是环境抖动，是 prebuilt-dist 契约落地时基线侧漏掉 build。

## AC

- [ ] 基线 worktree 在重跑前拿到 dist，且构建失败维持 fail-closed。`worker-fan-in.ts` 在 `git worktree add` 之后、重跑基线之前对 `baseDir` 执行与任务侧同源的构建（`ensurePrebuiltDist`，或按 `HEAD^{tree}` 复用已有 prebuild）；构建失败 ⇒ verdict 仍是 `not-evaluated` 且 reason 点名构建失败，⛔ 不得退化成 `exempt`/干净。
  证据（可跑）：`bash plugin/scripts/dispatch-worktree-setup.sh /tmp/quay-base-check <root>` 后走新路径，`test -f /tmp/quay-base-check/packages/quay/dist/quay.js && echo OK`；旧行为对照为 `PREBUILT_DIST_MISSING`。
- [ ] A/B 两臂都取到可判定值：develop 上既存的红判 `exempt`（或 develop-wide），只在任务分支引入的红仍判 `task-introduced-red`（负控制）。两臂用真实入口 `runBaselineEquivalence` + 真实 git worktree 跑，⛔ 不用桩日志替代重跑。
  证据（可跑）：真实基线 worktree 里 `bash <baseline>/scripts/test.sh --static-checks 2>&1 | grep -c PREBUILT_DIST_MISSING` 为 0；`node --test plugin/test/worker-fan-in-baseline-red.test.mjs` 全绿（含新臂）。
- [ ] 基线构建代价可见：`baseline-red` 的 trace/reading 记录 `build_dist_ms` 与 `prebuiltSource`（`fresh-build` / `tree-keyed-reuse`），同一 tree 不重复构建。
- [ ] 回归：`plugin/test/worker-fan-in-baseline-red.test.mjs` 既有 AC1–AC5 与 fail-closed 一条保持绿；新增臂不得把"构建没跑成"折叠为"基线干净"。

## DoD

真实落地：在一个真实红轮上回读 —— 最新 `fan-in-suite-*~baseline-*.log` 不再含 `PREBUILT_DIST_MISSING`，该轮 `baseline-red` step trace 带 `build_dist_ms`/`prebuiltSource` 且 verdict 不是 `not-evaluated`；同时在同一入口跑出"任务侧引入的红仍不豁免"的负控制读数。若落地时恰好无红轮，用同一入口在临时仓库复现红/不红两臂，把命令原文与输出贴进 Evidence（只用桩日志不算）。

## Touches

- `tasks/gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist.md`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/worker-fan-in-baseline-red.test.mjs`
