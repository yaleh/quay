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
