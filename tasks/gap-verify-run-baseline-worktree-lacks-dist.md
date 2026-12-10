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

- [x] verify 侧基线 worktree 在重跑前拿到 dist，且构建失败维持 fail-closed。`runVerifyBaseline` 在 `git worktree add` 之后、`resolveRerunCommand` 之前对基线树执行与 fan-in 侧同源的构建（复用 `ensurePrebuiltDist`，或同一个按 `HEAD^{tree}` 键控的 prebuild 缓存）；构建失败 ⇒ 该 A/B 仍是 `signatures:null` + reason 点名构建失败（⛔ 不得被读成"基线干净"）。
  证据（可跑）：真实基线 worktree 上 `test -f <baseDir>/packages/quay/dist/quay.js && echo OK`（旧行为对照：ABSENT 且 rerun 日志含 `scripts/test.sh: PREBUILT_DIST_MISSING`）；有 dist 时同一 rerun 入口的日志里 `grep -c "scripts/test.sh: PREBUILT_DIST_MISSING"` = 0。⚠️ 用真实 rerun 入口取读数，⛔ 不要用 `test.sh --static-checks`——它不走 `require_prebuilt_dist`，在无 dist 的树上也 exit 0。→ 读数见 Evidence E1（真实 rerun 入口，前后对照），fail-closed 见 E4。
- [x] 红 scoped 门的 A/B 能取到可判定值：develop 上既存的红 ⇒ `baselineAvailable:true` 且分类为 baseline-red（⛔ 不是 not-evaluated）；只在任务分支引入的红仍分类为 must-fix / task-introduced（负控制）。
  证据（可跑）：用真实 `runVerify` 入口（同一 `worker-verify.test.mjs` 的真实绿路径夹具形态 + 真实 git worktree / 真实 build / 真实 `scripts/test.sh`）跑两臂，贴 stdout JSON 的 `classification` / `baselineAvailable` / `baselineRed`。→ 见 Evidence E2（真 `worker-driver --verify-run`，两臂）。
- [x] 与 fan-in 侧共享词表与缓存：verify 读数（或 `verify-state-<task>.json`）记录 `prebuiltSource` / `build_dist_ms`；同一 develop tree 的第二次 A/B 不重复构建（`tree-cache` 且 `build_dist_ms:null`）。
  → 见 Evidence E3。
- [x] 回归：`plugin/test/worker-verify.test.mjs` 现有 13 条全绿；`--verify-run` 既有绿/红分类、`argv` 逐元素相等与 verify-state 契约不变；新增臂不得把"构建没跑成"折叠为"基线绿"。
  → 见 Evidence E4。

## DoD

真实落地：在一个真实红 scoped 门上跑 `worker-driver --verify-run`，回读 stdout 单行 JSON 与 `verify-state-<task>.json` —— `baselineAvailable:true`、分类不是 not-evaluated、基线侧带 build 读数；同时在同一入口跑出"任务引入的红仍不豁免"的负控制。若落地时无红 scoped 门，用同一入口在临时仓库跑红/不红两臂，把命令原文与输出贴进 Evidence（只用桩日志或只改 fixture 日志不算）。

→ 已按"临时仓库两臂"落地（E2/E3 贴出命令原文与 stdout 单行 JSON、verify-state 原文）；真实红 scoped 门由 `git clone --local --shared` 的临时仓库提供，构建是真实 `build-dist.mjs`，重跑是真实 `scripts/test.sh`，⛔ 无桩日志参与该读数。

## Evidence

落地提交：`b5acb89ed`（分支 `task/gap-verify-run-baseline-worktree-lacks-dist`，仅 `plugin/scripts/worker-driver.ts` + `plugin/test/worker-verify.test.mjs` 两文件）。

### E1 — AC1：基线 worktree 的 dist 前置（同一真实 rerun 入口，前后对照）

临时仓库 `EVID=/data/home/yale/work/quay-worktrees/.verify-baseline-evidence`（`git clone --local --shared` 本仓；`develop` 上以 fan-in 的 ff 方式落地了一个**真实红**测试 `packages/quay/test/zz-verify-baseline-fixture.test.mjs`），探针基线树 `BASE=/data/home/yale/work/quay-worktrees/.verify-baseline-ac1probe`（`git worktree add --detach "$BASE" develop` + 真 `dispatch-worktree-setup.sh "$BASE" --root "$EVID"`）：

```
# [A] 旧行为：provision 之后、dist 构建之前
$ test -f "$BASE/packages/quay/dist/quay.js" && echo OK || echo ABSENT
ABSENT
$ bash "$BASE/scripts/test.sh" packages/quay/test/zz-verify-baseline-fixture.test.mjs
EXIT=3
$ grep -c 'scripts/test.sh: PREBUILT_DIST_MISSING' <log>
1
scripts/test.sh: PREBUILT_DIST_MISSING: the test entry does not build; build before running tests:

# [B] 同一 worktree，跑过 ensurePrebuiltDist 的同一组构建命令之后
$ test -f "$BASE/packages/quay/dist/quay.js" && echo OK
OK
$ bash "$BASE/scripts/test.sh" packages/quay/test/zz-verify-baseline-fixture.test.mjs
EXIT=1
$ grep -c 'scripts/test.sh: PREBUILT_DIST_MISSING' <log>
0
✖ zz develop-red fixture (1.006937ms)
test at packages/quay/test/zz-verify-baseline-fixture.test.mjs:4:1
```

⇒ 无 dist 时基线的 rerun 入口**读不出任何失败签名**（exit 3 + PREBUILT_DIST_MISSING）；同一入口在 dist 就位后给出可解析的失败签名。

### E2 — AC2：真实红 scoped 门上的两臂（真 `worker-driver --verify-run`）

```
$ node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --verify-run \
    --task gap-verify-baseline-evidence \
    --worktree "$EVID" --root "$EVID"

# 臂 A —— develop 上既存的红（scoped 门红在同一个文件）
{"event":"verify-run","task":"gap-verify-baseline-evidence","argv":["bash",".../scripts/test.sh","--for-task","gap-verify-baseline-evidence","--allow-thin"],"exitCode":1,"classification":"baseline-red","mustFix":[],"baselineRed":["packages/quay/test/zz-verify-baseline-fixture.test.mjs"],"baselineAvailable":true,"failures":[{"file":"packages/quay/test/zz-verify-baseline-fixture.test.mjs","test":"zz develop-red fixture","cause":"zz develop-red fixture"}],"reason":null,"prebuiltSource":"fresh-build","build_dist_ms":632,"stateFile":"$EVID/.quay/verify-state-gap-verify-baseline-evidence.json"}
# $EVID/.quay/verify-state-gap-verify-baseline-evidence.json
{"task":"gap-verify-baseline-evidence","mustFix":[],"baselineRed":["packages/quay/test/zz-verify-baseline-fixture.test.mjs"],"classification":"baseline-red","prebuiltSource":"fresh-build","build_dist_ms":632,"writtenAt":"2026-12-10T11:21:26.916Z"}

# 臂 B（负控制）—— 只在任务分支引入的红（把 develop 上全绿的 plugin/test/worker-verify.test.mjs 改成红）
{"event":"verify-run","task":"gap-verify-baseline-evidence",...,"classification":"must-fix","mustFix":["plugin/test/worker-verify.test.mjs"],"baselineRed":[],"baselineAvailable":true,"failures":[{"file":"plugin/test/worker-verify.test.mjs","test":"zz task-introduced red (evidence arm B)","cause":"zz task-introduced red (evidence arm B)"}],"reason":null,"prebuiltSource":"tree-cache","build_dist_ms":null,...}
```

### E3 — AC3：同一 develop tree 的第二次 A/B 命中 tree-cache

```
# 同一命令再跑一次（develop tree sha 未变）
{"event":"verify-run",...,"classification":"baseline-red","baselineAvailable":true,"prebuiltSource":"tree-cache","build_dist_ms":null,...}
$ git -C "$EVID" rev-parse 'develop^{tree}'
051341178b6fffcdf3914c23d915c9fcc0d43b42
$ ls "$EVID/.quay/prebuilt-dist/"
051341178b6fffcdf3914c23d915c9fcc0d43b42
```

### E4 — 回归 + fail-closed 臂（真 git 夹具）

- 新增 4 条测试（真 git 仓库 / 真 `git worktree add` / 真 `ensurePrebuiltDist` 入口；桩只替代"被构建的产物"与"测试运行器"，⛔ 不替代被测逻辑）：baseline-red 臂、must-fix 负控、**构建失败 fail-closed**（`classification:"not-evaluated"`、`prebuiltSource:"build-failed"`、`reason` 含 `baseline-prebuild-failed`、`baselineRed:[]`）、第二次 A/B 的 `tree-cache`。
- scoped 门（fan-in 的同一命令）：`bash scripts/test.sh --for-task gap-verify-run-baseline-worktree-lacks-dist --allow-thin` → exit 0，`tests 182 / pass 181 / fail 0 / skipped 1`；`plugin/test/worker-verify.test.mjs` 的原有 13 条全绿，`argv` 逐元素相等与 verify-state 既有键不变（只**增加** `prebuiltSource` / `build_dist_ms` 两键，`runVerifyRerun` 的读取面只看 `task` / `mustFix`）。
- `anti-drift-touches-check.ts --task gap-verify-run-baseline-worktree-lacks-dist --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (4 glob(s))`。

## Dark axis (ADR-007)

- 该轴仍暗,理由:worker-driver 早已 import worker-fan-in（既有模块边），本次只新增该已 import 模块里一个已导出符号的调用，未新增/移动模块或文件，L_D 模块图无新边可测。

## Touches

- `tasks/gap-verify-run-baseline-worktree-lacks-dist.md`
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/worker-verify.test.mjs`