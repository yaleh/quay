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

- [x] 基线 worktree 在重跑前拿到 dist，且构建失败维持 fail-closed。`worker-fan-in.ts` 在 `git worktree add` 之后、重跑基线之前对 `baseDir` 执行与任务侧同源的构建（`ensurePrebuiltDist`，或按 `HEAD^{tree}` 复用已有 prebuild）；构建失败 ⇒ verdict 仍是 `not-evaluated` 且 reason 点名构建失败，⛔ 不得退化成 `exempt`/干净。
  证据（已跑，见 Evidence ①②）：旧行为在真实 worktree 上复现（provisioning 后 `test -f /tmp/quay-base-check/packages/quay/dist/quay.js` ⇒ ABSENT；真 rerun 入口 ⇒ exit 3 + `scripts/test.sh: PREBUILT_DIST_MISSING`，零失败签名行）；新路径（`ensurePrebuiltDist` on `baseDir`）⇒ `{"ok":true,"source":"fresh-build","buildDistMs":12064}` 且 `test -f` ⇒ OK、同一重跑入口 ⇒ exit 0。构建失败臂 ⇒ `verdict=not-evaluated` + `reasonKind=baseline-prebuild-failed` + reason 点名失败命令，且基线重跑**根本没开始**（无 `~baseline-*.log`）。
- [x] A/B 两臂都取到可判定值：develop 上既存的红判 `exempt`（或 develop-wide），只在任务分支引入的红仍判 `task-introduced-red`（负控制）。两臂用真实入口 `runBaselineEquivalence` + 真实 git worktree 跑，⛔ 不用桩日志替代重跑。
  证据（已跑，见 Evidence ②）：`node --experimental-strip-types --test plugin/test/worker-fan-in-baseline-red.test.mjs` ⇒ `tests 25 / pass 25 / fail 0`（新增 5 臂）。正臂 `verdict=exempt`；负控 `verdict=hard-red / task-introduced-red`。两臂的基线侧都是**真** `scripts/test.sh`（源真 `prebuilt-dist-preflight.sh`）+ 真 build 子进程 + 真 `git worktree add`。
  ⚠️ AC 里建议的探针 `--static-checks | grep -c PREBUILT_DIST_MISSING` **不测这条契约**：`--static-checks` 走 `run_static_checks`（`scripts/test.sh:1588`），它从不调 `require_prebuilt_dist`，所以在无 dist 的树上也 exit 0。本仓库真正的 dist 消费入口是 `loop.rerun_command` = `["bash","{worktree}/scripts/test.sh","{files}"]`——就用它取的真实读数（见 Evidence ①）。
- [x] 基线构建代价可见：`baseline-red` 的 trace/reading 记录 `build_dist_ms` 与 `prebuiltSource`（`fresh-build` / `tree-keyed-reuse`），同一 tree 不重复构建。
  证据（见 Evidence ③）：共享 step trace 的 `baseline-red` 逐轮 `{"prebuiltSource":"fresh-build","build_dist_ms":53,"treeKeyedReuse":false}` ⇒ 同一 develop tree 的下一轮 `{"prebuiltSource":"tree-cache","build_dist_ms":null,"treeKeyedReuse":true}`；夹具 build 脚本的自报行里基线路径只出现 **1** 次（直接量，⛔ 不从自报标签反推）。⚠️ 词表：AC 的 `tree-keyed-reuse` 是**概念名**，共享词表（`prebuilt-dist-preflight.sh` 与 `PrebuiltDistSource` 同一套）里该事实的取值是 `tree-cache`，故另给布尔投影 `treeKeyedReuse:true` 供直接 grep，⛔ 未另造第二个 `prebuiltSource` 取值。
- [x] 回归：`plugin/test/worker-fan-in-baseline-red.test.mjs` 既有 AC1–AC5 与 fail-closed 一条保持绿；新增臂不得把"构建没跑成"折叠为"基线干净"。
  证据：同上 25/25 绿——既有 AC1–AC5 与 `fail-closed` 一条**逐字未改**仍绿；新增 fail-closed 臂断言 `state === "not-evaluated"` + `reasonKind === "baseline-prebuild-failed"` + 无基线日志，⛔ 未把「构建没跑成」写成「基线干净」。

## DoD

真实落地：在一个真实红轮上回读 —— 最新 `fan-in-suite-*~baseline-*.log` 不再含 `PREBUILT_DIST_MISSING`，该轮 `baseline-red` step trace 带 `build_dist_ms`/`prebuiltSource` 且 verdict 不是 `not-evaluated`；同时在同一入口跑出"任务侧引入的红仍不豁免"的负控制读数。若落地时恰好无红轮，用同一入口在临时仓库复现红/不红两臂，把命令原文与输出贴进 Evidence（只用桩日志不算）。

**本次走的是后半条（落地时无红轮）**：同一入口 `runMechanicalFanIn` → `runBaselineEquivalence` 在临时**真**仓库（真 git worktree / 真 build 子进程 / 真 `scripts/test.sh`）跑出 exempt 与 task-introduced-red 两臂，命令与输出见 Evidence ②③。唯一仍是测试缝的是**触发 suite 红的那条 suite 命令**（`suiteCommand`，机制读的缝，与既有 AC5/AC2-e2e 同款）——基线侧的**重跑**是真实脚本，不是桩日志。真实红轮的回读由下一次红 fan-in 产生（该轮 `baseline-red` trace 即本机制的读数面）。

## Evidence

① 真实 worktree 上的旧行为 → 新路径（命令原文 + 输出）:

```
$ git -C <wt> worktree add --detach /tmp/quay-base-check develop
$ bash plugin/scripts/dispatch-worktree-setup.sh /tmp/quay-base-check --root <wt>
worktree-include: done — 5 file(s) copied into /tmp/quay-base-check
$ test -f /tmp/quay-base-check/packages/quay/dist/quay.js && echo OK || echo ABSENT
ABSENT
$ bash /tmp/quay-base-check/scripts/test.sh plugin/test/prebuilt-dist-preflight.test.mjs; echo EXIT=$?
scripts/test.sh: PREBUILT_DIST_MISSING: the test entry does not build; build before running tests:
EXIT=3
$ node --experimental-strip-types -e 'ensurePrebuiltDist({worktree:"/tmp/quay-base-check",root:"/tmp/quay-base-cache"})'
{"ok":true,"source":"fresh-build","buildDistMs":12064,"reason":null,"last":null}
$ test -f /tmp/quay-base-check/packages/quay/dist/quay.js && echo OK
OK
$ bash /tmp/quay-base-check/scripts/test.sh plugin/test/prebuilt-dist-preflight.test.mjs; echo EXIT=$?
scripts/test.sh: prebuilt-dist source=unknown fresh
EXIT=0
```

按位置读法（硬规则 2）：`grep -c "scripts/test.sh: PREBUILT_DIST_MISSING"` 无 dist ⇒ **1**，有 dist ⇒ **0**。
⚠️ 朴素 `grep -c PREBUILT_DIST_MISSING` 在有 dist 的日志里仍是 1，命中的是**测试自己的名字**（`prebuilt-dist-preflight.test.mjs` 的 `✔ AC1 — no dist at all exits 3 PREBUILT_DIST_MISSING …`）——所以计数必须带前缀，否则这条判据会恒真。

② 同一入口的红/不红两臂（真 git worktree + 真 build + 真 `scripts/test.sh`）：

```
$ node --experimental-strip-types --test plugin/test/worker-fan-in-baseline-red.test.mjs
[AC1 pre-fix control] verdict=not-evaluated prebuiltSource=not-applicable reason=baseline-side signatures unevaluable: no-failure-signature-lines
[AC1/AC2 positive]    verdict=exempt        build_dist_ms=53 prebuiltSource=fresh-build
[AC1 fail-closed]     verdict=not-evaluated reasonKind=baseline-prebuild-failed reason=baseline prebuild failed: prebuilt-dist build failed: node /tmp/baselinered-dist-buildfail-*/baseline/packages/quay/scripts/build-dist.mjs (exit 1)
[AC2 negative]        verdict=hard-red/task-introduced-red prebuiltSource=fresh-build
[AC3]                 round1=fresh-build/55ms round2=tree-cache/null baselineBuilds=1
ℹ tests 25   ℹ pass 25   ℹ fail 0
```

③ 同一 develop tree 不重复构建（直接量）：`/tmp/quay-base-cache/.quay/prebuilt-dist/364813d83fb7a367f053e0b1bfc8cf2538dda19d`；第二次 `ensurePrebuiltDist` ⇒ `{"ok":true,"source":"tree-cache","buildDistMs":null}`（wall 24 ms，cache key = develop tree SHA）。

④ 5b 扫描（修完一处 ≠ 只此一处）：`grep -rn 'worktree", "add", "--detach"' plugin/scripts/*.ts` 共 6 处创建 worktree；其中**会跑测试**的基线 A/B 形态 2 处：
  - `plugin/scripts/worker-fan-in.ts:3562` —— **本任务已修**；
  - `plugin/scripts/worker-driver.ts:7151`（`runVerifyBaseline`，`--verify-run` 的基线 A/B）—— **同一形态、同样无 dist 构建**，本次**未改**（不在本任务 Touches / AC 内，且它有自己的 verify-state 契约，需独立任务与测试）。留作本条的 Follow-up：`--verify-run` 在红 scoped 门上仍会得到 `baseline-red` 类的未评估读数。
  - 对照组（已做对）：`plugin/scripts/full-suite-runner.ts:966` 的一次性验证 worktree 经 `provision-verify-worktree.sh` provisioning，而**那个**脚本会建 Core CLI dist——正是本任务补上的那一步。

- 该轴仍暗,理由:本次改动只在 worker-fan-in.ts 内复用已导出的 ensurePrebuiltDist（零新增 import、零新增模块边、零新文件），L_D/L_G 结构读数本轮未重新测量

## Touches

- `tasks/gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist.md`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/worker-fan-in-baseline-red.test.mjs`
