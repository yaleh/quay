---
id: gap-verify-run-baseline-worktree-lacks-dist
title: --verify-run 的基线 A/B（runVerifyBaseline）不建 dist，既存红在 verify 侧恒为 not-evaluated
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

`--verify-run` 的既存红 A/B（`plugin/scripts/worker-driver.ts:7136` `runVerifyBaseline`）与 fan-in 的 baseline A/B 同形：建基线 worktree、provision、重跑，但**不建 dist**，因此 verify 侧的基线读数恒为未评估。

- `runVerifyBaseline` 用 `git worktree add --detach <baseDir> develop` 建 `.verify-baseline-<task>-<pid>-<ts>`（`worker-driver.ts:7148` 附近），接着用 `dispatch-worktree-setup.sh` provision（`:7156`）。该脚本头注释第 40 行明写 **"No dist build"**：只复制 `.quay/config.yml` 与已存在的 `plugin/vendor/*/dist`，不建 `packages/*/dist`。
- 随后 `resolveRerunCommand(worktree, baseDir, files)`（`:7158` 附近；本仓库 = `bash <base>/scripts/test.sh <files>`）在无 dist 的基线树上 exit 3 `PREBUILT_DIST_MISSING`、`# tests 0`、无失败签名行 ⇒ `parseFailureSignatures` 读不懂 ⇒ `signatures: null` ⇒ 上层得到 `baselineAvailable:false`，分类退化为不可判定。
- 注意与已知形态区分：`--verify-run` 的 `exitCode:3 + classification:"not-evaluated" + failures:[]` 通常是**任务侧** worktree 没 dist（新 worktree 的已知前置）；本条说的是**基线侧**同一条前置，两者独立。

这是刚完成的 `gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist`（done，commit `5e626c508`）明确留下的 Follow-up：该任务只在 `worker-fan-in.ts:3700` 给 **fan-in 的** 基线树补了 `ensurePrebuiltDist`，其 Evidence ④ 逐字写着 `plugin/scripts/worker-driver.ts:7151`（`runVerifyBaseline`，"同一形态、同样无 dist 构建"）**未改**、留作独立任务。`git show --stat 5e626c508` 只含 `worker-fan-in.ts` 与它的测试；`grep -n ensurePrebuiltDist plugin/scripts/worker-driver.ts` 为空（`worker-fan-in.ts:3285` 已导出该函数，worker-driver 已从 worker-fan-in 导入多个符号，复用不需要新模块边）。

## AC

- [ ] verify 侧基线 worktree 在重跑前拿到 dist，且构建失败维持 fail-closed。`runVerifyBaseline` 在 `git worktree add` 之后、`resolveRerunCommand` 之前对基线树执行与 fan-in 侧同源的构建（复用 `ensurePrebuiltDist`，或同一个按 `HEAD^{tree}` 键控的 prebuild 缓存）；构建失败 ⇒ 该 A/B 仍是 `signatures:null` + reason 点名构建失败（⛔ 不得被读成"基线干净"）。
  证据（可跑）：真实基线 worktree 上 `test -f <baseDir>/packages/quay/dist/quay.js && echo OK`（旧行为对照：ABSENT 且 rerun 日志含 `scripts/test.sh: PREBUILT_DIST_MISSING`）；有 dist 时同一 rerun 入口的日志里 `grep -c "scripts/test.sh: PREBUILT_DIST_MISSING"` = 0。⚠️ 用真实 rerun 入口取读数，⛔ 不要用 `test.sh --static-checks`——它不走 `require_prebuilt_dist`，在无 dist 的树上也 exit 0。
- [ ] 红 scoped 门的 A/B 能取到可判定值：develop 上既存的红 ⇒ `baselineAvailable:true` 且分类为 baseline-red（⛔ 不是 not-evaluated）；只在任务分支引入的红仍分类为 must-fix / task-introduced（负控制）。
  证据（可跑）：用真实 `runVerify` 入口（同一 `worker-verify.test.mjs` 的真实绿路径夹具形态 + 真实 git worktree / 真实 build / 真实 `scripts/test.sh`）跑两臂，贴 stdout JSON 的 `classification` / `baselineAvailable` / `baselineRed`。
- [ ] 与 fan-in 侧共享词表与缓存：verify 读数（或 `verify-state-<task>.json`）记录 `prebuiltSource` / `build_dist_ms`；同一 develop tree 的第二次 A/B 不重复构建（`tree-cache` 且 `build_dist_ms:null`）。
- [ ] 回归：`plugin/test/worker-verify.test.mjs` 现有 13 条全绿；`--verify-run` 既有绿/红分类、`argv` 逐元素相等与 verify-state 契约不变；新增臂不得把"构建没跑成"折叠为"基线绿"。

## DoD

真实落地：在一个真实红 scoped 门上跑 `worker-driver --verify-run`，回读 stdout 单行 JSON 与 `verify-state-<task>.json` —— `baselineAvailable:true`、分类不是 not-evaluated、基线侧带 build 读数；同时在同一入口跑出"任务引入的红仍不豁免"的负控制。若落地时无红 scoped 门，用同一入口在临时仓库跑红/不红两臂，把命令原文与输出贴进 Evidence（只用桩日志或只改 fixture 日志不算）。

## Touches

- `tasks/gap-verify-run-baseline-worktree-lacks-dist.md`
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/worker-verify.test.mjs`