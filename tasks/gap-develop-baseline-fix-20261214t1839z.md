---
id: gap-develop-baseline-fix-20261214t1839z
title: develop 基线连续 2 次非 clean（61 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 4f998ca8322b5cd1b5952df4bc9929be49046137
  nonCleanSince: 2026-12-14T18:39:13.139Z
  consecutiveNonClean: 2
  ageMinutes: 61
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-14T18:39:13.139Z`，年龄 61 分钟；state=not-evaluated (task-side-signatures-unevaluable: no runnable failing-file set: failing-lines-unattributable-to-files)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=4f998ca8322b5cd1b5952df4bc9929be49046137，evaluatedAt=2026-12-14T19:40:47.128Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录，2026-12-15）

请求动作的第一臂**没有对象**（载体 `reds: []`：这两轮根本没有可重跑的红文件）⇒ 走第二臂：修基线评估本身。
两轮（`2026-12-14T18:39Z` / `19:40Z`）都是同一个任务 `gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard`
的 fan-in，两个**互相独立**的成因：

**① 一条 ✔ 通过的测试被读成失败行（位置判据 / 硬规则 2）。**
生产 suite 日志（`.quay/fan-in-suite-gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard~wk-prod-anchor~1797273037844-69c660.log`）
里 `# tests 6588 / # pass 6588 / # fail 0`，`^not ok` 0 行，`__PERFILE__ … passed=false` 0 行；唯一含
`passed=false` 的那一行是**第 5165 行**，一条**通过的**测试（本仓 `worker-fan-in-spec-attribution.test.mjs` 的 AC1② 用例名逐字引用了这个形状）。
`parseSuiteLogFailures` 用的是 `line.includes("passed=false")` ⇒ `failingLines: 1 / files: []` ⇒ 调用方写成
`failing-lines-unattributable-to-files`（一个**假的**「有失败行却归因不出」）。
修法：该判定改用**位置锚定**的 `SIG_PERFILE_RE`（`parseFailureSignatures` 早就在用的同一条正则 —— 单一正本），
并把 `extractFirstFailureLine`（needs-human 的 reason 来源）这个**同族兄弟调用点**一并锚定（硬规则 5b；
`runner-red-parse.ts` 已在 `gap-runner-perfile-pattern-unnchored-self-match-phantom-red` 修过这一族）。

**② 零失败行的红轮被当成「develop 又红了一轮」（硬规则 4b：代理量 ≠ 直接量）。**
这两轮都计入了「连续非 clean」，但它们的 develop 基线树上**一个文件都没跑过** —— 那一轮唯一的直接量是
「任务树的 suite 红了」，它不是「develop 红了」的读数。载体的连续段因此到 2、年龄过 60min，而**同一 develop**
在 `18:13Z` 的真实求值是 `reds: 0`（`gap-task-store-read-authority-develop-ref` 的 `develop-red-set` 事件：
`{"develop":"4f998ca8322b","reds":0,"evaluatedFiles":2}`）⇒ 被推进越过阈值、立了一条假的基线修复任务。
修法：读得懂但**零失败行**（`no-failing-lines-in-suite-log`）取独立成因 token `no-task-side-failures`，载体按
「本轮没有观测 develop」落盘：`carryDevelopRedReading` 连续段**原样沿用**（⛔ 不递增；⛔ 也不归零 —— 归零只能由
一次 `clean` 求值做，硬规则 3b）。有失败行却归因不出 / 日志读不出**仍是** `task-side-signatures-unevaluable`
且照旧推进 —— 那是「输入读不懂，该修解析器/该看日志」的升级信号，⛔ 不折成「没观测」而静默消失。

⛔ 不改 baseline-red-exempt 的豁免判据、不改 suite 红/绿的判定（那一轮仍是 red，fail-closed）、不新增 suite 运行、
不另造第二个红集载体。`🚧 已知残留`：载体现值的连续段 2 / `nonCleanSince 18:39` 不会被这一改动回改 —— 它由
**下一次真实求值**写成 `clean / 0`（= 本任务的 AC2，待外部）。

## Touches
- tasks/gap-develop-baseline-fix-20261214t1839z.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs
- plugin/test/worker-fan-in-spec-attribution.test.mjs

## Acceptance Criteria
- [x] 修好基线评估本身（请求动作第二臂）：(a) 一条 **✔ 通过**测试的显示名引用 `__PERFILE__ … passed=false` 时不再被读成失败行（生产日志第 5165 行逐字重放：`failingLines 1 → 0`、reason `failing-lines-unattributable-to-files → no-failing-lines-in-suite-log`）；(b) 零失败行的红轮取独立成因 `no-task-side-failures` 且**不推进** develop 连续非 clean 计数（有失败行却归因不出 / 日志读不出仍取 `task-side-signatures-unevaluable` 并照旧推进）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## Definition of Done
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Evidence

### EV1 — ①的位置判据：生产日志逐字重放（同一个真实载体，BEFORE / AFTER）

日志（只读，fan-in suite 日志；本轮 `# tests 6588 / # pass 6588 / # fail 0`、尾部 `# suite red infra-error`、`__PERFILE__ … passed=false` 0 行）：
`.quay/fan-in-suite-gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard~wk-prod-anchor~1797273037844-69c660.log`

第 5165 行（逐字，含 Unicode ✔）：

```
✔ AC1② — `__PERFILE__ … lint passed=false` 单独出现 ⇒ 不把 `lint` 当测试文件（伪阶段名有独立取值） (0.172406ms)
```

复跑（`readFailedTestFiles` / `parseSuiteLogFailures` 对**同一份生产日志**，root = 该轮的 task worktree）：

```
BEFORE: {"evaluated":false,"reason":"failing-lines-unattributable-to-files"}
        failingLines: 1  files: []  pseudo: ["lint"]  unclassified: []
AFTER : {"evaluated":false,"reason":"no-failing-lines-in-suite-log"}
        failingLines: 0  files: []  pseudo: []  unclassified: []
```

⇒ 载体里那个 `failing-lines-unattributable-to-files` 是**假的**：日志里一条失败行都没有。

### EV2 — ①的两个方向（测试，含正控制）：`plugin/test/worker-fan-in-spec-attribution.test.mjs`

```
ok … 位置判据 — a PASSING test whose display name quotes `__PERFILE__ … passed=false` is NOT a failing line
# tests 9 / # pass 9 / # fail 0
```

该用例同时断言：同一形状落在**行首**时仍是一条失败记录（`{files: [], failingLines: 1, pseudoStages: ["lint"]}`，
与既有 AC2(d) 逐字同值）；`extractFirstFailureLine` 不选中 ✔ 行、仍选中真实 per-file 失败行。

### EV3 — ②两个世界不折叠（测试）：`plugin/test/develop-red-set.test.mjs`

```
ok … AC2 (e2e) — a suite red with NO failing test line reports `no-task-side-failures`, and an unattributable one does not
ok … AC2 (streak axis) — `no-task-side-failures` CARRIES the streak; an unreadable input still ADVANCES it
# tests 31 / # pass 31 / # fail 0
```

两条 e2e 走**真实** `runMechanicalFanIn`：
· 基础设施红（日志点不出任何失败测试文件）⇒ `developRedObservation.reasonKind = no-task-side-failures`；
· `not ok 1 - lint: 5 problems`（有失败行、归因不到文件）⇒ 仍 `task-side-signatures-unevaluable`（两 token 不相等）。

连续段读数（真载体形状：`consecutiveNonClean 2 / nonCleanSince 2026-12-14T18:39:13.139Z` + 本轮 `evaluatedAt 19:40:47.128Z`）：

```
no-task-side-failures             ⇒ {"consecutiveNonClean":2,"nonCleanSince":"2026-12-14T18:39:13.139Z","ageMinutes":61,"state":"not-evaluated"}   ← 原样沿用
task-side-signatures-unevaluable  ⇒ {"consecutiveNonClean":3,"nonCleanSince":"2026-12-14T18:39:13.139Z","ageMinutes":61,"state":"not-evaluated"}   ← 负控制仍推进
```

### EV4 — 回归：worker 自验证入口与 scoped 门

`worker-driver.ts --verify-run`（本 worktree）：

```
{"event":"verify-run","exitCode":0,"wallMs":33067,"classification":"green","mustFix":[],"baselineRed":[],"failures":[],"reason":null}
```

`bash <worktree>/scripts/test.sh --for-task gap-develop-baseline-fix-20261214t1839z --allow-thin`（merge develop 之后，日志 `/tmp/scoped-gate-devbaseline.log`）：

```
rc=0
ℹ tests 50 / ℹ pass 50 / ℹ fail 0
✔ AC2 (e2e) — a suite red with NO failing test line reports `no-task-side-failures`, and an unattributable one does not
✔ AC2 (streak axis) — `no-task-side-failures` CARRIES the streak; an unreadable input still ADVANCES it
✔ 位置判据 — a PASSING test whose display name quotes `__PERFILE__ … passed=false` is NOT a failing line
```

（本条门的 prebuilt-dist 前置是**真实 build 步骤**：worktree 里先跑
`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`；产物不进 git。）

`anti-drift-touches-check`：

```
ANTI-DRIFT OK: task gap-develop-baseline-fix-20261214t1839z — 4 actual file(s), all within declared Touches (4 glob(s))
```

`registry-bare-filename-scan --check`：

```
PASS: bare-filename scan found 11 referenced script(s) + 983 extra-kind ref(s); … none in dead set (after=15)
```

机械翻 done 门（`fan-in-ac-completion-gate.ts --worktree <worktree>`，**读的是本分支的任务体**）：

```
{"ok":true,"status":"pass-external","checked":1,"unchecked":2,"message":"剩余未勾 2 项均为（待外部）/外层验证——可翻 done"}
```

⚠️ 同一时刻 MCP `task_check`（它读**主检出**的旧副本，仍是 `## AC（draft）`/`## DoD（draft）` 且未勾）报
`{"gate":"execute->done","ok":false,"acTotal":0,"acChecked":0}`：那是**另一棵树上的旧载体**，不是本分支的读数；
本任务的翻门是上面这条（fan-in 的 ac-preflight 也读 `--worktree`）。

### EV5 — 载体现值（未回改，待下一次真实求值覆盖）

`worker-driver.ts --develop-red-reading --json`（提交前读）：

```
{"state":"not-evaluated","reading":{"consecutiveNonClean":2,"nonCleanSince":"2026-12-14T18:39:13.139Z","ageMinutes":61,"state":"not-evaluated"},"liveAgeMinutes":84,"crossed":true,"triggeredBy":["ageMinutes"],"action":{"action":"filed","taskId":"gap-develop-baseline-fix-20261214t1839z"}}
```

⇒ 本任务的优先信号仍是「已立案、越线」（这不是本任务能自证的量：它由**下一次真实求值**写出 —— AC2/DoD 标 `（待外部）`，
⛔ 不由执行者代写）。

## ADR-007 暗轴

该轴仍暗,理由:本任务只改基线评估的失败行判据与「未观测 develop」的处置(两处纯读/写侧)，未改变模块依赖结构，无新增 L_D/L_G 读数。

## 本轮收尾读数（worker）

- 分支：`task/gap-develop-baseline-fix-20261214t1839z`（从 `develop` fork）；实现提交：
  `fan-in: anchor the per-file failure predicate; a red round with zero failing test lines is not a develop observation`。
- worktree 由 `dispatch-worktree-setup.sh` 铺出（`node_modules` 软链 + `.quay/config.yml` 经 `worktree-include`）。
- merge develop：无冲突（带入的是兄弟任务 `gap-develop-red-set-honest-not-evaluated-on-green-round` 的任务体变更）。
- 未改：`.quay/*.json` 载体（driver 的唯一写面）、suite 红绿判据、baseline-red-exempt 豁免判据。

## Blocker

**2026-12-14T21:32:31.935Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-develop-baseline-fix-20261214t1839z.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/measure-suite-reporter.mjs plugin/scripts/suite-scheduler.ts plugin/scripts/worker-fan-in.ts plugin/test/measure-suite-reporter.test.mjs plugin/test/suite-scheduler.test.mjs plugin/test/worker-fan-in-baseline-red.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 6f07c166b0e1a668ec38a965beaed1007746e02d observed e35a0bec81a1e005a94275447b7da218f57259b1. The pre-landing checks verified d0bd5068d2c9346a4fbf48f18529b87a206073a5 on base 6f07c166b0e1a668ec38a965beaed1007746e02d; develop is now e35a0bec81a1e005a94275447b7da218f57259b1. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate d0bd5068d2c9346a4fbf48f18529b87a206073a5 was verified on base 6f07c166b0e1a668ec38a965beaed1007746e02d; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
