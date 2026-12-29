---
id: gap-develop-baseline-fix-20261229t1444z
title: develop 基线连续 3 次非 clean（35 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: b5fd459ecd9d6fd5261d96178d12db3c7180235f
  nonCleanSince: 2026-12-29T14:44:58.593Z
  consecutiveNonClean: 3
  ageMinutes: 35
  state: reds
  fixCommit: 1f60bd55a
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-29T14:44:58.593Z`，年龄 35 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=b5fd459ecd9d6fd5261d96178d12db3c7180235f，evaluatedAt=2026-12-29T15:20:42.983Z）：
- `plugin/test/launch-settings.test.mjs::AC7 — the settings file loads cleanly under claude --settings (no validation error)` (files: plugin/test/launch-settings.test.mjs; firstSeen 2026-12-29T14:44:58.593Z)
- `plugin/test/rework-predictors.test.mjs::AC1: the real corpus yields ≥600 analysable tasks with the full field set` (files: plugin/test/rework-predictors.test.mjs; firstSeen 2026-12-29T14:44:58.593Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Root cause（逐条取证，两条红都不是代码回归）

取证件：`.quay/fan-in-suite-*~baseline-*.log`（驱动机器上三次连续求值的同一份失败表）+ 主检出 `.quay/worker-outcome.jsonl`。

**红 1 `launch-settings.test.mjs::AC7` —— 判据把「够不着 claude」记成「settings 被拒」。**
失败读数（三次求值逐字相同，确定性、非 flake）：`claude --settings must exit 0` / `127 !== 0` /
`/home/yale/.local/bin/claude: line 2: /tmp/quay-fanin-rerun-home-…/.nvm/versions/node/v24.21.0/bin/claude: No such file or directory`。
机制：suite 与 fan-in 重跑都在**隔离 HOME** 下跑（`full-suite-runner.ts` `suiteHomeEnv`：HOME 改指
`/tmp/quay-*-home`，PATH 不动）⇒ `/home/yale/.local/bin/claude` 这个 shim **在场**，但它是
`exec "$HOME/.nvm/versions/node/v24.21.0/bin/claude"`（读 `$HOME`）⇒ 目标不存在 ⇒ exit 127；
`spawnSync` 的 `r.error` 为 null（不是 ENOENT）⇒ 旧的 NOT-EVALUATED 分支不触发 ⇒ 判据assert
「must exit 0」⇒ 红。即：**被测对象在本环境不可达**被写成了**不合格**（硬规则 3b）。

**红 2 `rework-predictors.test.mjs::AC1` —— 对 append-only 运行时日志要求「绝对零残行」，不可能再取真。**
失败读数：`every line of the production carrier parses` / `1 !== 0` ⇒ `ds.outcomes.malformedLines === 1`。
取证件（主检出 `.quay/worker-outcome.jsonl` 第 4765 行 / 共 4771 行）：
`{"ts":"…12:07:18.182Z","task":"gap-codebuddy…","selector_r` + `{"ts":"…12:07:25.158Z","task":"gap-claim-…",…}`
= 写作 A 的前 111 字节**无换行结尾的残片** + 写作 B 的完整行（B 可解析；A 那段内容确实丢了）。
机制：载体是 **gitignored、append-only、多写者**的运行时日志，进程在追加中途被杀即留下残片，下一写者
的行接在同一物理行 ⇒ 1 行不可解析。那段字节在 git 之外 ⇒ **代码侧无法回改** ⇒ 该断言从此永久红，
把一个历史字节残渣变成与本次改动无关的基线红（当时 `blockedTasks` 已 3 个）。

## Touches
- tasks/gap-develop-baseline-fix-20261229t1444z.md
- plugin/test/launch-settings.test.mjs
- plugin/test/rework-predictors.test.mjs

## 修复内容（判据重锚，不改产品代码 —— 两条红都不在产品代码里）
1. `launch-settings.test.mjs` AC7：NOT-EVALUATED 的识别面从「只有 ENOENT」扩到 `exit 127 + stderr 含
   not found / No such file or directory`（= launcher 目标在本环境不可达），skip 时把成因写进读数。
2. `rework-predictors.test.mjs` AC1：`malformedLines === 0` → **解析率下限 `≥99%` + 残行数逐次
   `t.diagnostic` 上报**。「少数历史残片」与「写者/解析器形状漂移」（≈100% 不可解析）相差两个数量级，
   1% 线两侧各留 40× 余量（实测 1/4771 = 99.979%）。⛔ 不是删判据：形状漂移仍红。

## Acceptance Criteria
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）——证据：任务分支（develop `adc37e368` + 修复 `1f60bd55a`）上 `node --test plugin/test/launch-settings.test.mjs plugin/test/rework-predictors.test.mjs` = **40 tests / 40 pass / 0 fail**；AC7 三形态分别验证（真实 HOME ⇒ pass；隔离 HOME〔fan-in 与 baseline 求值的实际形态〕⇒ skip NOT-EVALUATED；claude 在场但拒绝 settings〔exit 1〕⇒ **仍红**，回归防护保留）；AC1 的解析率判据两臂分别验证（真实载体 1/4771 ⇒ 99.979% 通过；同一真实 loader 上注入 3% 形状漂移 ⇒ 96.94% ⇒ 失败）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## Definition of Done
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 dark-axis record
- L_D import-graph（develop + 修复提交，`plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 (files=882 edges=2866)

## 收尾读数（本会话实跑，逐条可复跑）

树 = develop `a293494d` + 修复 `1f60bd55a`（`git merge develop` 已做，非 ff 无冲突）。

- **scoped 门（真跑，green）**：`bash <wt>/scripts/test.sh --for-task gap-develop-baseline-fix-20261229t1444z --allow-thin`
  ⇒ `ℹ tests 40 / pass 40 / fail 0 / skipped 0 / todo 0`，日志里 `✖` 命中 **0**。
- **verify-run / verify-rerun**：`--verify-run` ⇒ `exitCode:0 classification:"green" mustFix:[] baselineRed:[] baselineAvailable:true`；
  `--verify-rerun` ⇒ `state:"nothing-to-rerun"`（must-fix 为空）。
- **anti-drift Touches**：`ANTI-DRIFT OK — 2 actual file(s), all within declared Touches (3 glob(s))`。
- **registry-bare-filename-scan --check**：`PASS … none in dead set (after=15)`，exit 0（⛔ 非 exit 3 not-evaluated）。
- **flip 闸** `fan-in-ac-completion-gate.ts --json` ⇒ `status:"pass-external"`（1/3 勾，剩余 2 项均为（待外部））。
- ⚠️ **新 worktree 的 dist 坑（给下一个 worker）**：`dispatch-worktree-setup.sh` 只铺 `node_modules` + `.worktreeinclude`
  （config.yml / vendor dist），**不含 `packages/*/dist`** ⇒ `scripts/test.sh` 直接 `PREBUILT_DIST_MISSING` exit 3
  （首轮 `--verify-run` 因此落成 `not-evaluated / no-failing-lines-in-suite-log`）。正确做法是用 fan-in step 5.7 的同一个机件：
  `ensurePrebuiltDist({worktree, root})`（`plugin/scripts/worker-fan-in.ts`）⇒ 本树实测 `source:"fresh-build" buildDistMs:679`。

## Sibling scan（硬规则 5b：修完一处，在同一载体里查同类的其它适用点）

- **AC7 族**（外部 CLI `spawnSync` + 只认 ENOENT 的「不可达」判定）：`grep -rn 'code === "ENOENT"' plugin/test/*.mjs`
  ⇒ **11 命中 / 6 文件**，逐条读过：除 `launch-settings.test.mjs:302,323` 外全部是 **fs 读文件**的 ENOENT
  （文件缺席本身就是被测对象）⇒ 同类只有这一处外部二进制形态。
  另查 `spawnSync("claude"|"gh"|"codex"|"agy")` ⇒ **5 命中**：`launch-settings`（已修）+ `codex-plugin-package.test.mjs:176`
  （`probe.status === 0` 判可用性 ⇒ 127 自然落进「不可用」分支，跳过而非假红，**形态不同、无需改**）。
- **零残行族**（对**生产** append-only 载体断言 malformed === 0）：`grep -rn 'malformedLines|corruptLines|malformed_lines' plugin/test/*.mjs`
  ⇒ **58 命中 / 15 文件**，再按「是否解析生产载体」交叉过滤：用 `mainCheckoutRoot` 找生产载体的测试共 **10** 个，
  其中带 malformed 断言的只有 `rework-predictors`（本处，已重锚）与 `design-evolution-readings:1302`（断言对象是**测试自建 fixture** 的 `mixed`，值恒为 1）
  ⇒ **对生产载体断言绝对零残行的只有这一处**，无第二个兄弟。

## 未做（诚实边界）

- 未去 **修复写者** `worker-driver.ts:appendOutcomeToFile` 的「残片拼接」隐患（`driver-runtime.ts:419` 的 dispatch-wake
  追加路径已有先例：追加前若 tail 无换行先补一个 `\n`）。理由：①本次两条红都不由它造成（残行已落在 git 之外的盘上，
  写者修好也不会让 malformed 变 0 —— 残片本身就是不可避免的，故判据必须容忍它，这才是本任务的承重改动）；
  ②它不在本任务 Touches 内，扩面改动 5600 行 load-bearing 文件的收益/风险不划算。⇒ 记为后续候选（写者补换行可以避免
  「B 被 A 的残片吞掉」，是真实但独立的一条改进）。
