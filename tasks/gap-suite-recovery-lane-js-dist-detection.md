---
id: gap-suite-recovery-lane-js-dist-detection
title: fan-in 恢复阶梯在安装形态下不可用：runner 判据只认 full-suite-runner.ts，而出厂 argv 是
  scripts/dist/full-suite-runner.js
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
**type:** execution

## Proposal

**现象（出厂安装形态下恢复阶梯结构性不可用）**

`recoverySuiteCommand`（`plugin/scripts/worker-fan-in.ts:1133`）用
`base.some((a) => /(^|[\\/])full-suite-runner\.ts$/.test(a))` 判定「这条 suite 命令是不是 runner 形态」，
**只认 `.ts` 后缀**。而 `resolveKernelSibling`（`plugin/scripts/driver-runtime.ts:226-237`）在**出厂安装**
（非源检出）形态下把 `full-suite-runner.ts` 解析成 `scripts/dist/full-suite-runner.js` ⇒
`defaultMechanicalSuiteCommand` 交给恢复阶梯的 argv 是
`node --no-warnings <plugin>/scripts/dist/full-suite-runner.js …`，谓词不命中 ⇒ 返回 `null` ⇒
每个 suite hang / incomplete / OOM 轮直接记
`recovery unsupported for this suite entry (no --lane-count control): node` 并 `break`，
**一次恢复轮也不跑**，整轮 `exited-not-landed`。

**三条独立读数（2026-12-11 复核，非静态抄录）**

1. 出厂 bundle 逐字：`~/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/worker-driver.js` 内
   `function recoverySuiteCommand(base, n, recLogFile) { const isRunner = base.some((a) => /(^|[\\/])full-suite-runner\.ts$/.test(a)); …`；
   同一安装里 `scripts/dist/full-suite-runner.js` **存在**、`scripts/full-suite-runner.ts` **不存在**、
   `packages/quay/src` **不存在**（⇒ `isKernelSourceCheckout()===false`，走 dist 回退）。
2. 直接跑出厂解析函数（命令与输出都实测）：
   `node --input-type=module -e 'const m=await import("file:///home/yale/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/driver-runtime.js"); console.log(JSON.stringify(m.kernelSiblingArgv("full-suite-runner.ts")))'`
   ⇒ `["node","--no-warnings","/home/yale/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/full-suite-runner.js"]`；
   用同一 argv 跑本仓库谓词 ⇒ `matches:false`。
3. 生产事故频率（第三方项目 `claudecodeui` 的 `.quay/fan-in-step-trace.jsonl`，按 ts 排序）：
   - `2026-10-29T10:31:10.248Z` `gap-ac435-codex-resident-host-driver-persistent`（originalConcurrency=128）
   - `2026-11-03T12:46:04.643Z` `gap-cockpit-knowledge-discovery-null-revision`（126）
   - `2026-12-11T02:48:20.044Z` `codebuddy-live-mode-readback`（19）

   三轮均记 `suite-recovery-unsupported`（reason 同上；只印 `suiteCmd[0]`=`node`，连错配的 argv 元素都不显示）。
   最近一轮的 suite 日志
   `.quay/fan-in-suite-codebuddy-live-mode-readback~wk-prod-anchor~1796956817110-b20b7e.log`：
   `suite-watchdog: ABORT guard=silence … silent_ms=241257`、`# cancelled 585`、
   `[full-suite-runner] SUITE-INCOMPLETE planned=584 terminal=2 missing=584` ——
   这正是恢复阶梯该接手的形态；实际 02:51:20Z `exited-not-landed`（task 仍 ready + 残留 worktree）。

**为什么 quay 自己的 suite 永远看不见**：源检出里 argv 是 `plugin/scripts/full-suite-runner.ts`，谓词命中；
本仓库 `.quay/fan-in-step-trace.jsonl` 的 `suite-recovery-unsupported` 计数 = **0**。
⇒ 缺陷只在出厂安装形态出现，且**没有一条测试覆盖该 argv 形态**——现有恢复测试 fixture 也只用 `.ts`
（`plugin/test/full-suite-runner-oom-policy.test.mjs:912, 947, 1002`）。

**修法**：谓词接受 runner 的两种交付形态（源码 `.ts` / bundle `.js`，仍按 basename 锚定），
并补一条以**安装形态 argv** 为输入的测试。⛔ 不放松「非 runner 命令 ⇒ null」的既有语义：
`delegated` / `loop.test_command` 没有已知并发旋钮，仍必须可区分地返回 `null`（硬规则 3b）。

**非目标**：本任务不改 `reason` 的诊断文案（只印 `suiteCmd[0]`）——本次仅记录观察，不扩大范围。

## Plan

1. 改 `recoverySuiteCommand` 的 runner 判据为 `/(^|[\\/])full-suite-runner\.(ts|js)$/`：
   保持 basename 锚定（`full-suite-runner.ts.bak`、`xfull-suite-runner.js` 仍不命中）与跨平台分隔符写法不变。
2. `plugin/test/full-suite-runner-oom-policy.test.mjs` 增两条用例：
   - unit：安装形态 argv ⇒ 非 null，且 `--lane-count` 与 `--log-file` 改写正确；
   - 集成：dist 形态 fixture 的恢复轮**真的被 spawn**（复用 `recoveryRoundsSeen`，argvFile 里能看到 `--lane-count`）。
   既有 `.ts` 用例逐字保留，作为「两种形态都认」的另一臂。
3. 负控制：先把新断言跑在**修复前**代码上（单行回退），记录红读数；再恢复修复跑绿。两次输出都贴进本任务。
4. 硬规则 5b：扫同族假定（见 AC5），把命中数与逐条处置写进 DoD。

## Acceptance Criteria

- [ ] AC1（能取假）：unit 断言 —— 对安装形态 argv
  `["node","--no-warnings","/x/plugin/scripts/dist/full-suite-runner.js","--buckets","gap-x","--log-file","/tmp/orig.log"]`
  调 `recoverySuiteCommand(argv, 48, "/tmp/rec-48.log")`：修复后返回**非 null**，且返回值同时满足
  ①含 `--lane-count 48`、②`--log-file` 的值是 `/tmp/rec-48.log`、③不含 `/tmp/orig.log`。
  修复前同一条断言返回 `null`（红）；两段输出（修复前/后）都贴。
- [ ] AC2（不退化，能取假）：非 runner 形态仍返回 `null` —— 至少两条：`["bash","-c","cd /w && npm test"]`
  与 `["node","--no-warnings","/x/plugin/scripts/some-other-runner.js"]`（后者证明谓词不是「任意 .js 都认」）。
  贴断言输出。
- [ ] AC3（真实安装形态输入，能取假）：用**出厂插件真实解析出的 argv**喂修复后的函数：
  `node --input-type=module -e '…import file:///home/yale/.claude/plugins/cache/quay/quay/0.34.0/scripts/dist/driver-runtime.js…'`
  的输出 ⇒ `recoverySuiteCommand(…, 48, recLog)` 非 null 且含 `--lane-count 48`。
  该 argv 由**被安装的产物**产出，不是手写常量；贴命令与输出。
- [ ] AC4（集成，能取假）：`full-suite-runner-oom-policy.test.mjs` 新增的 dist 形态恢复用例中，
  `recoveryRoundsSeen(argvFile)` **≥ 1** 且恢复 argv 含 `--lane-count`；修复前同一条用例恢复轮数 = **0**
  （并可在输出/step trace 里看到 `suite-recovery-unsupported`），修复后 ≥ 1。贴前后读数。
- [ ] AC5（硬规则 5b 同族扫描）：贴 `grep -rn 'full-suite-runner\\\.ts' plugin/scripts/*.ts` 的实际命中
  （条数 + 前 3 条内容）与逐条处置（改/不改及理由）；若另有「按 `.ts$` 断言 argv」的兄弟点，一并列出处置。

## Definition of Done

- [ ] `plugin/scripts/worker-fan-in.ts` 的 runner 判据同时接受 `.ts` 与 `.js`；
- [ ] 新增 unit + 集成用例，`bash scripts/test.sh --for-task gap-suite-recovery-lane-js-dist-detection` 绿
  （缺产物按 `PREBUILT_DIST_MISSING` 处理，⛔ 不以全量 suite 替代）；
- [ ] AC1–AC5 的「修复前红 / 修复后绿」两段读数都贴进任务体；
- [ ] 变更 land 到 develop（fan-in）。

## Touches

- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/full-suite-runner-oom-policy.test.mjs`
- `tasks/gap-suite-recovery-lane-js-dist-detection.md`（自身）