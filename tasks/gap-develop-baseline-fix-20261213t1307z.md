---
id: gap-develop-baseline-fix-20261213t1307z
title: develop 基线连续 2 次非 clean（270 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: d9381c0162af0826f927d720437033d8cb4e7d24
  nonCleanSince: 2026-12-13T13:07:03.396Z
  consecutiveNonClean: 2
  ageMinutes: 270
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-13T13:07:03.396Z`，年龄 270 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=d9381c0162af0826f927d720437033d8cb4e7d24，evaluatedAt=2026-12-13T17:37:32.382Z）：
- `plugin/test/select-tests-for-touches.test.mjs::AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)` (files: plugin/test/select-tests-for-touches.test.mjs; firstSeen 2026-12-13T13:07:03.396Z)

**根因（本轮在 worktree 实测）**：`plugin/test/ac979-carrier-measurement-witness.test.mjs` 是一个 scan-type test —— 它的 `loadAc979Criterion()` 用 `fs.readdirSync(path.join(REPO_ROOT, "goals"))` 从 LIVE `goals/` store 里找唯一的 `AC-979-*.md` 记录（并要求恰好 1 个）。该文件随 `2c4d7fe9c` 落地时没有同步在 `plugin/scripts/scan-scope-declarations.json` 的 `goals/` 声明里登记，于是 `--scan-scope-audit` 的完备性半边（`declared + exempt = detected`，硬规则 5b）报出 `unclassified: 1` 并 exit 1。红的是**声明数据**，不是 ac979 的断言：该文件自身 9/9 绿。

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

**本轮的修法（声明数据，不是改断言）**：把 `plugin/test/ac979-carrier-measurement-witness.test.mjs` 登记进既有的 `goals/` scope —— 该 scope 已经承载了其它所有「读 LIVE goals/ store」的 ratchet（`ac179`/`ac214`/`ac247`/`ac248`/`ac249`/`ac250`/`ac926` …）。它属于这一族的理由与它们同形：新增一个 `goals/AC-*.md` 就是它 inventory 断言的新输入，而 basename pairing 永远不会把 `goals/AC-*.md` 映射到它。

**第二个根因（上一轮 fan-in 的 suite 红，2026-12-13T19:45 实测）**：任务侧 suite 红在
`plugin/test/full-suite-runner-provider-home-isolation.test.mjs::AC5` 与 `plugin/test/agy-stage1-adapter.test.mjs`，
两者都不在本任务 delta 内、单独跑全绿（见 Evidence）。机制：`full-suite-runner.ts` 的 pre-suite 清扫
`sweepRunNamespaces()` 本意扫**环境** `/tmp/quay-run-*`，但 suite 内任何测试 spawn 的真 runner 都继承了
`TMPDIR=<外层>/quay-suite-<id>-XXXX`，于是它扫的是**外层 run 的私有根**：删掉外层自己的
`quay-run-<外层id>/`（隔离 provider home + 已播种的 stable dist）以及外层正中途创建的 sibling 目录。
修法：runner 在自己的 suite 根建立后导出 `QUAY_SUITE_NESTED_RUNNER=1`（`suite-temp-root.sh` 在 adopt/create
两臂同样导出），嵌套 runner 见到该标记即跳过这次清扫——私有根由外层在 teardown 整体回收。

**第三个根因（2026-12-13 本轮实测，fan-in suite 唯一的 added 红）**：`plugin/test/agy-stage1-adapter.test.mjs::D1`
的判据不是任务树的性质，而是 **operator 家目录的安装状态**。`agy-stage1-selfcheck.sh` 在
`~/.local/share/quay/quay.js` 缺席时**不打印**累积的 FAIL，而是以 `RESULT: NOT-EVALUATED`（exit 3）收尾
（stable-dist 门）。D1 断言 `/RESULT: FAIL/`，却让 selfcheck 继承进程的 HOME：开发机上该 dist 真实存在 ⇒ 绿；
`full-suite-runner` 的隔离 provider HOME（`provisionSuiteHome` 只播种 auth/config，**不播种 dist**）里没有 ⇒ 红。
同一棵树两个答案，于是 fan-in 的 baseline A/B（task 侧 suite 走 runner 的隔离 HOME、develop 侧 rerun 走直连
`scripts/test.sh` 的真 HOME）把它读成 `task-introduced-red: added=plugin/test/agy-stage1-adapter.test.mjs` ——
**基线比较的两侧环境不同**，这才是 develop 基线评估本身的缺陷。
修法：按 D4 早已使用的形状，给 D1 一个自带 placeholder stable dist 的私有 HOME（`homeWithStableDist()`），
D4 改用同一 helper。D1 判的是「缺 mcp_config ⇒ FAIL」的静态读数，dist 不是它要考的量。

## Touches
- tasks/gap-develop-baseline-fix-20261213t1307z.md
- plugin/scripts/scan-scope-declarations.json
- plugin/test/select-tests-for-touches.test.mjs
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/suite-temp-root.sh
- plugin/test/agy-stage1-adapter.test.mjs

## Evidence
- `node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit --root <worktree>`
  - 修前：detected=50 declared=45 exempt=4 unclassified=1（`plugin/test/ac979-carrier-measurement-witness.test.mjs`）⇒ `FAIL: declared (45) + exempt (4) != detected (50)`，exit 1
  - 修后：detected=50 declared=46 exempt=4 unclassified=0 ⇒ `OK: every scan-type test is declared or exempt`，exit 0
- `node --test --test-reporter=tap plugin/test/select-tests-for-touches.test.mjs` ⇒ `# tests 35 / # pass 35 / # fail 0`
- `node --test --test-reporter=tap plugin/test/ac979-carrier-measurement-witness.test.mjs` ⇒ `# tests 9 / # pass 9 / # fail 0`（红的是声明，ac979 自身从未红）
- 注：两条未勾项的 `（待外部）` 注解此前被内联反引号包住（`` `（待外部）` ``），`isExternalVerificationItem` 的位置判据（注解必须在**裸文本末尾**）读不到 ⇒ 本轮去掉反引号，注解形态改为裸尾。

**跨运行临时根清扫（第二个根因）的取证与两臂对照：**
- 单独跑（无并发）：`node --test plugin/test/full-suite-runner-provider-home-isolation.test.mjs` ⇒ `# tests 5 / # pass 5 / # fail 0`；`node --test plugin/test/agy-stage1-adapter.test.mjs` ⇒ `# tests 46 / # pass 46 / # fail 0`。
- 同一台机器上**并发**跑 runner 家族时复现 AC5 红（`QUAY_SUITE_NESTED_RUNNER=1` 未设 ⇒ 探针 namespace 被嵌套 runner 的 pre-suite 清扫删除）。
- 探针两臂（`TMPDIR=<tmp>` 下预置 `quay-run-probe*/keep/marker`，再跑 provider-home-isolation）：
  - 无标记（旧行为）：`probe_left=0` —— 探针被嵌套 runner 的 pre-suite 清扫删掉。
  - 带标记（修复后）：`probe_left=1` —— 嵌套 runner 跳过清扫，探针保留。
- `QUAY_SUITE_NESTED_RUNNER=1 node --test --test-reporter=tap plugin/test/full-suite-runner-*.test.mjs plugin/test/tmux-leak-scan.test.mjs plugin/test/test-isolation-check.test.mjs`
  ⇒ `# tests 310 / # pass 309 / # fail 0 / # skipped 1`（同一条命令不带标记时 AC5 红 ⇒ 修复正臂）。

**agy D1 的家目录依赖（第三个根因）的取证与两臂对照（2026-12-13 本轮）：**
- 环境差读数（既有 fan-in suite 日志）：所有走 `full-suite-runner`（隔离 HOME，root 形如 `quay-suite-<runId>-XXXX` + `quay-run-<runId>/home`）的 suite 日志都 `✖ D1 a missing MCP config …`；所有直连 `scripts/test.sh`（真 HOME，root 形如 `quay-suite-<pid>-XXXX`）的 `baseline` / `rerun` 日志都 `✔ D1`。同一 commit 两种环境两种答案。
- 失败文本（`.quay/fan-in-suite-gap-develop-baseline-fix-…~1797192781179-8e1540.log`）：
  `RESULT: NOT-EVALUATED (no stable dist at /tmp/quay-suite-mfigapde-E6eJ6q/quay-run-mfigapde/home/.local/share/quay/quay.js …)` —— 断言 `/RESULT: FAIL/` 因此不匹配。
- 两臂对照（`HOME=<空隔离 home>`，模拟 runner 环境；同一 HOME 先跑修前代码、再跑修后代码）：
  - 修前（`git checkout HEAD -- plugin/test/agy-stage1-adapter.test.mjs`）：`# tests 1 / # pass 0 / # fail 1`。
  - 修后：`# tests 1 / # pass 1 / # fail 0`。
- 整文件两环境：隔离空 HOME ⇒ `# tests 46 / # pass 46 / # fail 0`；真实 HOME ⇒ `# tests 46 / # pass 46 / # fail 0`。
- scoped 门：`bash scripts/test.sh --for-task gap-develop-baseline-fix-20261213t1307z --allow-thin` ⇒ 全绿（见 round 记录）。
- 真实全量 suite：由 fan-in 的 `full-suite-runner` 跑（它自己就是那个导出标记的外层 runner），本轮 exit 后由 driver 机械执行。

**2026-12-14 复核（develop 已推进后重跑；上一轮 fan-in 因 non-fast-forward 未落地，本轮 merge develop 后逐条复测）：**
- `git merge --no-edit develop`（吸收 `4fe4d5622` / `c6df3f8da`）⇒ 无冲突；`status` 保持 driver 上一轮写入的 `done`。
- worktree 的 `PREBUILT_DIST_STALE` 先出现（`select-tests-for-touches` 的 AC10/AC11 因此 exit 3）——是**工作树的 dist 陈旧**，不是本任务改动：在工作树内跑 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 后两条转绿（`git status` 仍干净，dist 是 ignored）。scoped 门随后全绿。
- `select-tests-for-touches.ts --scan-scope-audit --root <worktree>` ⇒ `OK: every scan-type test is declared or exempt`，exit 0（原红项 `AC3 — the REAL repo` 复测绿）。
- `node --test --test-reporter=tap plugin/test/select-tests-for-touches.test.mjs` ⇒ `# tests 35 / # pass 35 / # fail 0`；`plugin/test/ac979-carrier-measurement-witness.test.mjs` ⇒ `9 / 9 / 0`。
- 嵌套 runner 探针（独立写在 /tmp，不入库；`TMPDIR=<parent>` 下预置 `quay-run-probe/keep/marker`，再 spawn 真 `full-suite-runner.ts`）：
  - 负臂（不设标记）⇒ `probe_left=0`，`full-suite-runner: pre-suite cleanup removed 1 stale /tmp/quay-run-* namespace(s)`；
  - 正臂（`QUAY_SUITE_NESTED_RUNNER=1`）⇒ `probe_left=1`，`full-suite-runner: nested runner — skipping the pre-suite /tmp/quay-run-* sweep`。
- `QUAY_SUITE_NESTED_RUNNER=1 node --test --test-reporter=tap plugin/test/full-suite-runner-*.test.mjs plugin/test/tmux-leak-scan.test.mjs plugin/test/test-isolation-check.test.mjs` ⇒ `# tests 310 / # pass 309 / # fail 0 / # skipped 1`（复现）。
- agy 两环境（本轮复跑）：`HOME=<空 mktemp>` ⇒ `46/46/0`；真实 HOME ⇒ `46/46/0`。修前负臂（`git show develop:plugin/test/agy-stage1-adapter.test.mjs` 落到临时文件名，跑 `D1`，隔离空 HOME）⇒ `# tests 1 / # pass 0 / # fail 1`，失败文本为 `=== RESULT: NOT-EVALUATED (no stable dist at <HOME>/.local/share/quay/quay.js …) ===`（临时文件已删）。
- scoped 门：`bash scripts/test.sh --for-task gap-develop-baseline-fix-20261213t1307z --allow-thin` ⇒ `tests 81 / pass 81 / fail 0`，exit 0。
- `plugin/scripts/sh-census-check.ts` ⇒ `PASS — embeddedInterpreterLines=6947 ≤ 6947, duplicateCopies=0 ≤ 0`（新增的只是 `export` 行，无解释器行）。
- `anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK — 5 actual file(s), all within declared Touches (6 glob(s))`。
- 仍未可测：AC4 / DoD 依赖 develop 上**修复提交之后**的下一次真实求值（本任务落地后由 driver 写 `.quay/develop-red-set.json`），故保持 `（待外部）`。

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [x] 嵌套 runner 不越界清扫外层 run 的私有临时根：`QUAY_SUITE_NESTED_RUNNER=1` 时跳过 pre-suite `/tmp/quay-run-*` 清扫（正负两臂见 Evidence，runner 家族 310 测试绿）
- [x] agy self-check 臂不再依赖 operator 家目录的 stable dist：`agy-stage1-adapter.test.mjs` 在隔离空 HOME 与真实 HOME 两种环境都 46/46 绿（两臂见 Evidence）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
- 该轴仍暗,理由:本任务只改 scan-scope 声明数据 + 一处跨运行临时根清扫的防护（full-suite-runner / suite-temp-root 的一个环境标记与提前返回）+ 一个测试用例的私有 HOME，不新增模块、抽象或包间依赖边，因此没有可支付的 L_D/L_G 读数。

## Blocker

**2026-12-13T22:48:00.192Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-develop-baseline-fix-20261213t1307z.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-develop-baseline-fix-20261213t1307z -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：39dc807b-7e23-40a7-8c52-f44807489ed6