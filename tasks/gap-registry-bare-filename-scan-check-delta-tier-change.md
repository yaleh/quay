---
id: gap-registry-bare-filename-scan-check-delta-tier-change
title: registry-bare-filename-scan 增加 --check-delta 并改 change 档：scoped gate
  自动覆盖，不靠 prompt 文字
status: ready
labels:
  - gap
  - defect
  - static-gate
  - checker
parent: null
children: []
extra: {}
---
## Finding

**scoped gate 结构上覆盖不到该 checker**：`registry-bare-filename-scan` 在 `plugin/scripts/runner-static-gate.ts:688` 标 `# @static-tier full`，理由是 whole-store 扫描；而 `select-static-checks-for-touches.ts` 的 scoped 子集按设计排除 full 档。于是「新增测试按裸文件名 pin 了死集脚本」只会在全量 suite 门暴露，且通常发生在 worker 已退出之后（2026-12-13 的 `canonical-json` 事故：`RED: referenced script(s) still in dead set`，0 tests executed）。

立即版（另一条任务）在 prompt 与 fan-in 里加了必跑步骤，但它仍依赖 prompt 被实际执行；本任务把同一判据做成 change 档 + delta 模式，让每次 scoped gate 自动覆盖。

**成本**：约 2–4 小时。

### 改法

1. `plugin/scripts/registry-bare-filename-scan.ts` 增加 `--check-delta <mergeBase>`：只收集 `git diff --name-only <mergeBase>...HEAD` 涉及文件中的裸文件名引用（沿用现有 `scanBareFilenameRefs` 的判据），再对已提交死集 `docs/analysis/dead-set-recomputed.json` 判定。
   - 需要一条**能取假的正样本**（例如内存中的合成载体过同一谓词），证明 delta 谓词不是恒零；
   - diff 没有触及任何扫描对象 ⇒ 输出 `not-applicable` 独立读数，不得与 `pass` 同形；
   - 既有 `--check`（whole-store + canary + 死集）逐字保留。
2. 把 registry 注释从 `# @static-tier full` 改为 `# @static-tier change`，补 `# @static-object plugin/test/** plugin/scripts/** docs/analysis/dead-set-recomputed.json` 与相应 scoped 模式，使 `select-static-checks-for-touches.ts` 在 Touches 命中这些路径时自动选中它；全量 suite 仍跑 `--check`。
3. 通过既有 registry 机制让 `--for-task` scoped 运行执行 delta 命令，⛔ 不新增手维护清单。

### 负控制

- 干净 diff ⇒ exit 0（delta 读数为 0 且正样本通过）。
- 触及 pin 死集脚本的测试 ⇒ exit 1 且点名。
- diff 未触及扫描对象 ⇒ `not-applicable`，不得 `pass`。
- whole-store `--check` 行为不变（canary/死集/exit 3）。

### 验证读数

- 在事故两个提交上对比：`a219ccf90` 的 worktree 跑 `--check-delta develop` ⇒ exit 1，< 5s，点名 `proposal-convergence.ts`；`04c104e06` ⇒ exit 0（贴墙钟与输出）。
- `select-static-checks-for-touches.ts --task <fixture> --commands` 在 Touches 含测试文件时包含 delta 命令（贴输出）。
- `node --test plugin/test/registry-bare-filename-scan.test.mjs plugin/test/select-static-checks-for-touches.test.mjs` 贴 tests/pass/fail。

## AC

- [x] AC1 `--check-delta <base>`：delta 收集 + `not-applicable` 独立态 + 可失败正样本。
  - 实现：`collectDeltaFiles`（`git diff --name-only <base>...HEAD` ∪ `git ls-files --others --exclude-standard`）+ `scanDeltaObjects`（每条判据都调 whole-store 的**同一个** per-kind 收集器：`scanCarrier` / `scanTestPinRefs` / `scanSourceBuiltinRefs` / `scanConfigGateRefs` / wrapper-delegate）+ `evaluateDelta`。四态独立：`pass`(0) / `fail`(1) / `not-applicable`(3) / `not-evaluated`(3)。
  - 可失败正样本：`runDeltaCanaries` 把 `KNOWN_SAMPLE` 放进内存合成载体，过 **两条** 臂（裸文件名载体臂 + 测试钉臂）；全域为空或缺样本 ⇒ 两臂皆 false ⇒ `fail`（实测见下「canary 取假」）。
  - 单测：`plugin/test/registry-bare-filename-scan.test.mjs` 25/25（含 `--check-delta reds on the INCIDENT shape … goes green when the pin is cleared`、`a delta that touches NO scan object reads not-applicable … never shaped like PASS`、`the delta predicate's positive sample CAN fail`、`an UNCOMMITTED (untracked) pin is part of the delta`）。
- [x] AC2 档位 `full → change` + object globs；scoped 选择实际包含它（贴输出）。
  - registry（`plugin/scripts/runner-static-gate.ts`）：
    ```
    # @static-tier change
    # @static-object plugin/test/** plugin/scripts/** docs/analysis/dead-set-recomputed.json
    # @static-scoped-command run_checker "registry-bare-filename-scan" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/registry-bare-filename-scan.ts" --check-delta --root "${repo_root}"
    run_checker "registry-bare-filename-scan" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/registry-bare-filename-scan.ts" --check --root "${repo_root}"
    ```
  - 机制（⛔ 无手维护清单）：新增 registry 注解 `@static-scoped-command`，`parseStaticCheckRegistry` 解析、`buildCommand` 用它作为 scoped 面命令行；全量 suite 仍执行 `run_checker` 行（`--check`）。
  - `select-static-checks-for-touches.ts --list`（真实 registry）：
    ```
    change	registry-bare-filename-scan [plugin/test/**, plugin/scripts/**, docs/analysis/dead-set-recomputed.json]
    ```
  - `--task gap-registry-bare-filename-scan-check-delta-tier-change --names` 第 22 行 = `registry-bare-filename-scan`；同一任务的 `--commands` 第 22 行 = `run_checker "registry-bare-filename-scan" node … --check-delta --root "<wt>"`。
  - `scripts/test.sh --for-task …` 的 scoped 相位实际执行它（日志 `/tmp/scoped-gate-delta2.log:36,137`）：
    ```
    scoped check: run_checker "registry-bare-filename-scan" node … --check-delta --root "<wt>"
    PASS: delta bare-filename scan base=develop@e5917e91 changed=6(committed=6 untracked=0) scanned=4 refs=0 extra=23 ms=69 — no delta reference is in the dead set (after=15)
    ```
  - 单测：`plugin/test/select-static-checks-for-touches.test.mjs` 34/34（含 `the real registry declares … change + objects + a scoped command`、`a test-file touch selects it and emits the DELTA command; a doc-only touch defers it`、hermetic `@static-scoped-command` 解析且不泄漏到下一个 block、以及 `the scoped command differs from the full one ONLY in the delta flag` 的漂移钉）。
- [x] AC3 负控制：clean 0；死集 pin 1 且点名；无扫描对象 not-applicable；`--check` 不变。
  - clean ⇒ 0：`PASS: delta bare-filename scan … refs=0 extra=23 … exit=0`（本分支真实 delta，见上）。
  - 死集 pin ⇒ 1 且点名（事故回放，见 AC4）：`RED: …` + `proposal-convergence.ts ← [test-pin] plugin/test/canonical-json-lib.test.mjs:231`。
  - 无扫描对象 ⇒ `not-applicable`（exit 3，输出**不含** `PASS:`）：
    ```
    not-applicable: delta bare-filename scan base=develop@cf14e431 changed=0(committed=0 untracked=0) scanned=0 refs=0 extra=0 ms=37 — none of the 0 changed file(s) is a scan object; NOT a pass (nothing was judged)
    exit=3
    ```
  - `--check` 不变：① registry 的 `--check` 命令行**逐字**钉在测试里（`delta-tier AC3/DoD — the full-suite command line stays BYTE-UNCHANGED`）；② 行为在四载体 fixture 上仍是 `0（一致）→ 1（注入死集引用）→ 0（还原）`（`--check (whole-store) behaviour is UNCHANGED on the same fixture`）；③ 活仓库 `--check` 仍 `PASS … none in dead set (after=15)`。
  - canary 取假（证明正样本不是恒真）：`runDeltaCanaries(new Set())` 两臂皆 false；端到端在缺 `KNOWN_SAMPLE` 的树里跑适用 delta ⇒ `state=fail`（reason 含 `canary`）、exit 1。
- [x] AC4 验证读数：事故两提交的 <5s 对比（贴命令/墙钟/exit）。
  - **口径订正（必须披露）**：AC 原文写「`a219ccf90` 的 worktree 跑 `--check-delta develop` ⇒ exit 1」。实测**不成立**，原因不是实现：`a219ccf90` 是 `develop` 的祖先 ⇒ `git diff develop...a219ccf90` 的 merge-base 就是 `a219ccf90` 自己 ⇒ delta 为空 ⇒ 正确读数是 not-applicable(3)。让该提交的改动进入 delta 的基线是它的父提交。下面同时贴两条读数（口径 = 各自命令逐字）。
    ```
    # 字面形态（口径不成立，逐字如实记录）
    $ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check-delta develop --root <a219ccf90-worktree>
    not-applicable: delta bare-filename scan base=develop@cf14e431 changed=0(committed=0 untracked=0) scanned=0 refs=0 extra=0 ms=37 — none of the 0 changed file(s) is a scan object; NOT a pass (nothing was judged)
    exit=3

    # 实质主张（事故提交自身的 delta）
    $ … --check-delta 'a219ccf90^' --root /home/yale/work/quay-worktrees/verify-delta-replay-a219
    RED: delta bare-filename scan base=a219ccf90^@650692ff changed=11(committed=11 untracked=0) scanned=10 refs=0 extra=8 ms=62 — referenced script(s) in the dead set
      proposal-convergence.ts  ← [test-pin] plugin/test/canonical-json-lib.test.mjs:231  { file: "proposal-convergence.ts", symbol: "shallowSortedJson", gone: /function_canonicalJSON\(/ },
    exit=1  wall=154ms

    # 修复提交（清掉裸文件名 pin 之后）
    $ … --check-delta '04c104e06^' --root /home/yale/work/quay-worktrees/verify-delta-replay-04c1
    PASS: delta bare-filename scan base=04c104e06^@458079b9 changed=1(committed=1 untracked=0) scanned=1 refs=0 extra=1 ms=38 — no delta reference is in the dead set (after=15)
    exit=0  wall=118ms
    ```
  - 两条主要读数均 **<5s**（0.154s / 0.118s），且点名精确到 file:line。
  - `node --test plugin/test/registry-bare-filename-scan.test.mjs plugin/test/select-static-checks-for-touches.test.mjs` ⇒ `tests 59 / pass 59 / fail 0`（25 + 34）。
- [x] AC5 `scripts/test.sh --for-task gap-registry-bare-filename-scan-check-delta-tier-change` exit 0。
  ```
  $ bash scripts/test.sh --for-task gap-registry-bare-filename-scan-check-delta-tier-change --allow-thin
  …
  PASS: delta bare-filename scan base=develop@e5917e91 … ms=69 — no delta reference is in the dead set (after=15)
  RESULT: PASS — every checker IN THIS DELTA went RED under its injected defect and GREEN on restore
  ℹ tests 59 / pass 59 / fail 0
  exit=0
  ```
  （首跑 exit 3 是 `PREBUILT_DIST_MISSING` 前置，非红：在 worktree 里跑 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 后重跑即 0。）

## DoD

REAL LANDING：在一个 touched 测试文件的 scoped 运行上，delta checker 实际执行并能在事故形态下变红；清掉 pin 后同一 scoped 运行变绿。

- [x] AC1–AC5 通过并贴读数。
- [x] 全量 suite 的 whole-store `--check` 保持逐字不变。
  - 命令行逐字钉在 `plugin/test/select-static-checks-for-touches.test.mjs`（`… --check --root "${repo_root}"` 的完整 `run_checker` 行必须以 byte-identical 存在）；`--check` 的判定代码未改，只在 `collectExtraRefs` 内把四类判据抽成共用函数（逐字节等价的搬移：`add()` 的 `scriptSet` 过滤在 helper 内保留）。
- [x] 新档位不让 scoped 运行付出 whole-store 成本（贴墙钟）。
  - 同一 worktree、同一轮、各 3 次：
    ```
    check run1 exit=0 wall=951ms   check run2 wall=942ms   check run3 wall=1014ms
    delta run1 exit=0 wall=145ms   delta run2 wall=146ms   delta run3 wall=152ms
    ```
    ⇒ scoped 面 ≈ 0.15s（whole-store 的 ~1/6.3），成本 ∝ delta 而非仓库规模。
- [x] REAL LANDING 的实证（不是 fixture 回声）：事故两提交在**真实历史**上的同一命令形态 —— a219ccf90（新增测试 pin 死集脚本）⇒ RED 点名 `proposal-convergence.ts`；04c104e06（清掉 pin）⇒ PASS。两次都走 scoped 面命令行 `--check-delta`，与 `scripts/test.sh --for-task` 实际执行的那一条逐字相同。

## Touches

- tasks/gap-registry-bare-filename-scan-check-delta-tier-change.md
- plugin/scripts/registry-bare-filename-scan.ts
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/select-static-checks-for-touches.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/registry-bare-filename-scan.test.mjs
- plugin/test/select-static-checks-for-touches.test.mjs

## Dark axis (ADR-007)

- L_G import-graph（本 worktree，2026-12-14）：valueSccs=0 typeSccs=0 reverseEdges=0（files=734 edges=2170）
- 依赖面说明：本任务给 `registry-bare-filename-scan.ts` 新增一条 import（`./git-runner.ts`），没有新增环、没有新增反向边（上读数与基线 `{"valueSccs":0,"typeSccs":0,"reverseEdges":0}` 相同）。

## Blocker

**2026-12-13T18:03:01.971Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor

**2026-12-13T21:52:49.392Z — 未落地根因已定位（repo-wide，⛔ 不是本任务的 delta）**

- 连续 4 轮同一签名：`added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs`。`git diff develop..HEAD` **不含**这两个文件；单独跑各自全绿（`full-suite-runner-provider-home-isolation.test.mjs` 5/5；`agy-stage1-adapter.test.mjs` 46/46）。
- **机制（两段，同一件事：full-suite 环境 ≠ 直连环境）**：
  1. `agy-stage1-adapter.test.mjs::D1` 断言的量是 **operator 家目录的安装状态**（`~/.local/share/quay/quay.js`）。suite 走 `full-suite-runner` 的隔离 provider HOME，而 `provisionSuiteHome` 只播种 auth/config、**不播种 dist** ⇒ selfcheck 以 `=== RESULT: NOT-EVALUATED (no stable dist at …/quay-run-…/home/.local/share/quay/quay.js)` 收尾，`/RESULT: FAIL/` 永不匹配。空 HOME 复现：`# tests 1 / # pass 0 / # fail 1`。
  2. `full-suite-runner-provider-home-isolation.test.mjs::AC5` 用固定全局路径 `/tmp/quay-run-sibling05|06`；suite 内 spawn 的嵌套 runner 继承外层 `TMPDIR`，其 pre-suite 清扫删掉外层 run 私有根及其中途创建的 sibling ⇒ `the sibling run's namespace is untouched` 为 false。
- **A/B 结构上读不到它**：baseline 侧重跑走 `bash {worktree}/scripts/test.sh {files}`（直连真 HOME、无并发），同一棵树两个答案 ⇒ 每轮机械判成 `task-introduced-red`。`.quay/fan-in-step-trace.jsonl` 显示同样这两个文件也是 `gap-suite-incomplete-zero-terminal-not-recovery`、`gap-os-anchor-install-hardcoded-launcher-model` 的 added 红 ⇒ **repo-wide 阻塞，不是单任务现象**。
- **依赖（不重复实现）**：修复已由 in-flight 任务 `gap-develop-baseline-fix-20261213t1307z` 实现在其分支 `task/gap-develop-baseline-fix-20261213t1307z`（head `c7345e109`：`QUAY_SUITE_NESTED_RUNNER=1` 令嵌套 runner 跳过跨运行清扫 + `homeWithStableDist()` 让 D1 不依赖 operator 家目录），尚未进 develop。本任务在该修复进 develop 后重新 merge develop 再退出；⛔ 不代为修改这两个不属于本任务 Touches 的文件。
- **本轮本任务侧全部已绿**：`bash scripts/test.sh --for-task gap-registry-bare-filename-scan-check-delta-tier-change --allow-thin` ⇒ exit 0（`scoped check: run_checker "registry-bare-filename-scan" … --check-delta` / `PASS: delta bare-filename scan base=develop@a32ac277 changed=6(committed=6 untracked=0) scanned=4 refs=0 extra=23 ms=72` / `ℹ tests 59 / pass 59 / fail 0`）；anti-drift ⇒ `OK: 6 actual file(s), all within declared Touches (7 glob(s))`；scoped-gate cache 已按 `develop@a32ac27754248978d82eb218799acc1bbee01fc5` 写入。

**2026-12-14T00:16:00.000Z — 阻塞已解除（develop `a0f2c952f` 合入后全量 suite 0 fail）**

- 合并 develop（HEAD `408639a21`，develop `a0f2c952f`）后，在本 worktree 用**真的 `full-suite-runner`**（隔离 HOME + systemd 之外的同一路径，即 fan-in 实际用的那条）跑全量：`# tests 13922 / # pass 13922 / # fail 0`，`planned=1154 terminal=1154`，日志 `/tmp/run-runner-probe3/full-suite.log`。同一命令在合并前（`acd4d756c`）仍红 3 文件：`agy-stage1-adapter`（D1）、`full-suite-runner-provider-home-isolation`（AC5）、`select-tests-for-touches`（scan-scope，develop 已记录红）。
- **修复来自两个非本任务的落地提交**：`4fe4d5622`（fan-in 的两条 rerun 改走同一个隔离 HOME ⇒ D1 在 A/B 两臂同形 ⇒ baseline-red；goal 判据 hermetic ⇒ goal918 绿）与 develop `a0f2c952f` 那批里的嵌套 runner 守卫 `QUAY_SUITE_NESTED_RUNNER=1`（嵌套 runner 不再清扫外层 run 的私有临时根 ⇒ AC5 绿）。
- **我自己对机制的直接控制（不是转述）**：
  - `TMPDIR=<tmp> node --input-type=module -e "sweepRunNamespaces()"`，预置 `quay-run-probe/keep/marker` ⇒ `cleaned=1 ["<tmp>/quay-run-probe"]`，目录被删 —— 正是 AC5 的失败成因（owner-less `quay-run-*` 一律清）。
  - `HOME=<空隔离 home> bash scripts/test.sh <上述两文件>` ⇒ `✖ D1` / `✔ AC5`（exit 1）；同一命令用真 HOME ⇒ 两者皆绿（exit 0）。这就是 A/B 两臂不对称的差读数。
- **本轮本任务侧（develop `a0f2c952f`）全部绿**：scoped gate exit 0（`PASS: delta bare-filename scan base=develop@a0f2c952 changed=6(committed=6 untracked=0) scanned=4 refs=0 extra=23 ms=64`，`ℹ tests 59 / pass 59 / fail 0`）；anti-drift ⇒ `OK: 6 actual file(s), all within declared Touches (7 glob(s))`；scoped-gate cache 已按 `a0f2c952fbedf63bcb9fc2616e525b1e0c438e85` 写入。
- 口径披露：该探针轮的 round state 被 runner 记成 `not-evaluated (leaked-processes)`（外层 `scripts/test.sh` 在 `--no-systemd-run` 下被清扫时仍活着，`reaped=true`）——这是探针环境的现象，与本任务 delta 无关；文件面读数是 `planned=1154 terminal=1154`、`13922 pass / 0 fail`。
