---
id: gap-routine-semantic-dedup-scan-main-entry-guard-divergence
title: "semantic-dedup-scan: 245 files define main but only 194 reference
  isDirectEntry; 33 files still compare import.meta.url or
  fileURLToPath(import.meta.url) against process.argv[1] wi"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
245 files define main but only 194 reference isDirectEntry; 33 files still compare import.meta.url or fileURLToPath(import.meta.url) against process.argv[1] without the shared guard, the exact pattern isDirectEntry's header documents as broken for dist bundles.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|main-entry-guard-divergence`
- 观测符号：`isDirectEntry`、`main`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:1055`
- `plugin/scripts/axis-generator.ts:424`
- `plugin/scripts/checked-in-write-check.ts:520`
- `plugin/scripts/dual-source-check.ts:98`
- `plugin/scripts/loop-complete-task.ts:161`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
Convert the 33 URL-compare tails to isDirectEntry; do not extract a monolithic runCli.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|main-entry-guard-divergence` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `main-entry-guard-divergence`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
    复核结果：finding 的**计数是估计值，不是读数**。按位置（`checker-lib.buildNonCodeMask` 掩掉注释/字符串后展平）重新枚举 `plugin/scripts`，
    实际载体是 **52 个文件**，不是 33；另外 finding 引用的 `gate-script-base.ts:1055` 只是 `isDirectEntry` 的注释头（定义现在 L1111），不是载体。
    处置：52 个全部改为 `isDirectEntry(import.meta, undefined, "<自身 basename>")`；⛔ 未引入 monolithic runCli（finding 的 suggestedAction 明确禁止）。
    详见下方 `## Disposition`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
    已修掉，且留下机械可核的钉子：`plugin/test/entry-guard-adoption.test.mjs` 原本在头注释里把这一族声明为
    「still-open family」（它只钉 IIFE 那一种拼写）——本任务把该族改为**零容忍判据**并补了两种臂的 fixture。
    A/B：同一份测试在修复前的树上 **RED，报出 52 个具名载体**；在修复后的树上 **GREEN**。复现命令见 `## Evidence`。

## DoD
- [x] 上面的判据实跑通过
    `node --no-warnings --experimental-strip-types --test plugin/test/entry-guard-adoption.test.mjs` → 8/8 pass（含 fixture 双臂 + 真树零命中）；
    同一文件在修复前树上 → `no plugin/scripts file carries a URL-compare entry guard` RED（OFFENDER_COUNT=52）。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
    修复由派发链的 worker 会话完成；例程 run `semantic-dedup-scan-1797055050918` 只产出 finding + 立案，未修改任何 tracked 文件。

## Disposition
两半：**改掉** + **把「这一族不该再出现」变成机械判据**（否则下一轮 semantic-dedup-scan 会把剩下的再报一次，concept 复发）。

1. **枚举口径**（硬规则 2 —— 按位置不按关键词）：注释里出现 `process.argv[1] === fileURLToPath(import.meta.url)` 不算载体
   （`gate-script-base.ts` 的头注释逐字引用已退役写法，`dispatch-preference-check.ts` 在注释里禁止它）。
   判定：掩掉非代码位置 + 折叠空白后，要求**比较算子结构性地位于两个操作数之间**（只允许调用包装/闭合括号/`.href` 干预）。
   迭代过程中的两次仪器纠错，均留下痕迹：
   - 固定字符窗口版**少算**：`wiring-coverage-check.ts` 的 `import.meta.url` 距它自己的 `process.argv[1]` 有 641 字符
     （中间是注释块），窗口版漏掉 ⇒ 改为展平后判定 ⇒ 51；
   - 结构版**漏掉变量中介**：5 个文件经局部变量走到比较（`live-web-address.ts` 的 `argv1`/`self`、
     `wiring-coverage-check.ts` 的 `entryReal`、`workflow-baseline-metrics.ts` 的 `_scriptPath`/`_thisFile`、
     `workflow-replay.ts` 的 `__filename`、`cross-machine-verify.ts` 的 `SELF`）⇒ 补一层变量派生跟随 ⇒ 52。
2. **是否已有机制在管**：有，但当时**只覆盖了两种拼写里的一种**。`plugin/test/entry-guard-adoption.test.mjs` 钉的是
   `const isDirect = (() => {…})()` 那种 arrow，并在头注释里显式声明「~38 个 one-liner 是 separate, still-open family」。
   ⇒ 失败点不是「没人管」，而是**判据的覆盖面小于缺陷族的实际拼写**（一个只钉一种写法的检查器，会让其余写法长期以「已覆盖」的样子存活）。
   本任务把该族并入同一判据，并删掉那段「out of scope」声明。
3. **未做的事**：没有把「定义了 `main` 但没有 guard」也算红（245 vs 194 里剩下的那些不能一律判缺陷——很多是普通库函数）。
   该边界在测试头注释里明写，避免绿灯被读成「所有 CLI 都已被 guard」。

## Evidence
- 修复前（`git archive develop` 到临时目录 + 新测试）：
  `node --no-warnings --experimental-strip-types --test plugin/test/entry-guard-adoption.test.mjs`
  → `✖ no plugin/scripts file carries a URL-compare entry guard`，`OFFENDER_COUNT=52`（具名列出）。
- 修复后（本任务 worktree）：同一命令 → 8/8 pass，真树零命中。
- 52 个载体逐个核过（不是抽样）：
  - esbuild `transformSync` 语法解析：52/52 通过（过程中抓出 2 个我引入的语法错并修掉）；
  - 直接调用 `--help`：52/52 非静默、无 crash（抓出 `workflow-baseline-metrics.ts` 丢 `main()` 调用并修掉）；
  - 被 import：52/52 打印 `IMPORTED`（guard 不在 import 时误触发）；
  - 静态：52/52 的 `expectedBase` 等于自身 basename 且 `./gate-script-base.ts` 导入里确实含该名字
    （第一版检查只验「有某个 base 导入」而放过 37 个缺名的文件 —— 是 `--help` 冒烟里的 `ReferenceError` 抓到的）。
- 既有行为回归：`experiments/quay-perpetual-stream/test/symlink-mirror-invocation.test.mjs` → 55/55 pass
  （其中 3 个被转换的文件 `gate-dispatch-coverage` / `workflow-baseline-metrics` / `workflow-replay` 正是它的 symlink↔real 两侧字节等价对照对象）。
- **scoped 门抓到一处真实回归（已修）**：`plugin/test/live-web-address.test.mjs` 的 AC5 real 臂把 helper **单独**拷进夹具，
  而 helper 新增了 `./gate-script-base.ts` 导入 ⇒ 夹具里解析不到 ⇒ 判据 NOT-EVALUATED ⇒ RED。
  修法不是放宽判据：把夹具改成拷**真实传递闭包**（实测 3 个文件），mutant / missing 两臂不变（仍然是「判据真的在调 helper」的控制）。
  证据：`plugin/test/live-web-address.test.mjs` 17/17 pass；改前 16/17（该臂 RED）。

## ADR-007 dark-axis record
- L_G archguard-runner: entitySccCount=0, directoryCycleCount=0 (six scopes, exit 0)

## Touches
- `plugin/scripts/ac61-staleness-disposition-check.ts`
- `plugin/scripts/ac69-slot-queue-gap-check.ts`
- `plugin/scripts/adr016-screen-use-check.ts`
- `plugin/scripts/allowed-tools-plugin-prefix-check.ts`
- `plugin/scripts/axis-generator.ts`
- `plugin/scripts/capability-catalog.ts`
- `plugin/scripts/capability-manifest-check.ts`
- `plugin/scripts/checked-in-write-check.ts`
- `plugin/scripts/checker-cost.ts`
- `plugin/scripts/checker-mechanical-spine-check.ts`
- `plugin/scripts/commit-message-verified-check.ts`
- `plugin/scripts/criterion-carrier-inline-check.ts`
- `plugin/scripts/cross-machine-verify.ts`
- `plugin/scripts/crystallization-half-life.ts`
- `plugin/scripts/dead-code-after-return-check.ts`
- `plugin/scripts/deletion-closure-check.ts`
- `plugin/scripts/dispatch-record-fingerprint-reason-check.ts`
- `plugin/scripts/dual-source-check.ts`
- `plugin/scripts/fan-in-workflow-retirement-check.ts`
- `plugin/scripts/gate-dispatch-coverage.ts`
- `plugin/scripts/gate-staleness-check.ts`
- `plugin/scripts/goal-driver-task-boundary-check.ts`
- `plugin/scripts/guard-lineage-check.ts`
- `plugin/scripts/inner-forensics.mjs`
- `plugin/scripts/inner-idle-log.ts`
- `plugin/scripts/kernel-sibling-resolution-check.ts`
- `plugin/scripts/l1-delivery-surface-check.ts`
- `plugin/scripts/live-web-address.ts`
- `plugin/scripts/loop-complete-task.ts`
- `plugin/scripts/malformed-task-check.ts`
- `plugin/scripts/obligation-ledger.ts`
- `plugin/scripts/orphan-session-check.ts`
- `plugin/scripts/outer-cron-registry.ts`
- `plugin/scripts/outer-retirement-precondition-check.ts`
- `plugin/scripts/pane-state-classify.ts`
- `plugin/scripts/preference-notification-check.ts`
- `plugin/scripts/profiles-role-coverage-check.ts`
- `plugin/scripts/registry-bare-filename-scan.ts`
- `plugin/scripts/resolve-quay-cli.ts`
- `plugin/scripts/retired-clause-check.ts`
- `plugin/scripts/shell-exec-bench.ts`
- `plugin/scripts/spec-declaration-point-check.ts`
- `plugin/scripts/test-framework-policy-check.ts`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/scripts/test-isolation-check.ts`
- `plugin/scripts/tmp-leak-pairing-check.ts`
- `plugin/scripts/tmux-test-isolation-check.ts`
- `plugin/scripts/transcript-delivery-check.ts`
- `plugin/scripts/verify-delivery-surface.ts`
- `plugin/scripts/wiring-coverage-check.ts`
- `plugin/scripts/workflow-baseline-metrics.ts`
- `plugin/scripts/workflow-replay.ts`
- `plugin/test/entry-guard-adoption.test.mjs`
- `plugin/test/live-web-address.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-main-entry-guard-divergence.md`

## Blocker

**2026-12-12T07:29:57.367Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: derivation must succeed: AC-302 candidate readings (cwd=/tmp/quay-suite-mfigapro-p2YCEu/lwa-crit-qHmXAS, nserve=1, ncand=2, nderived=0):; pid=2847976 addr=- cause=argv-port-kernel-assigned,carrier-helper-unavailable(exit=1); pid=2847997 addr=- cause=argv-no-serve-subcommand,carrier-helper-unavailable(exit=1) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac302-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac291-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs,packages/quay/test/ac289-criterion-address-derivation.test.mjs changed=-]
- run_id：wk-prod-anchor
