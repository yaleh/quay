---
id: gap-develop-baseline-fix-20261224t1338z
title: develop 基线连续 2 次非 clean（202 分钟，not-evaluated）—— 修基线，别让
  baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: dcc836bc7ca2a1a05ca87dbe492482d45c4720a9
  nonCleanSince: 2026-12-24T13:38:17.000Z
  consecutiveNonClean: 2
  ageMinutes: 202
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-24T13:38:17.000Z`，年龄 202 分钟；state=not-evaluated (watchdog-killed: watchdog-killed: baseline rerun aborted (spawn timeout after 300000ms (SIGKILL process group): bash))）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=dcc836bc7ca2a1a05ca87dbe492482d45c4720a9，evaluatedAt=2026-12-24T17:00:44.621Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
根因链（每一环都有本轮读数）：
1. **两臂同形**：载体 `.quay/develop-red-set.json` 是 `not-evaluated / watchdog-killed: baseline rerun aborted (spawn timeout after 300000ms (SIGKILL process group): bash)`；同一轮 `.quay/fan-in-step-trace.jsonl` 的 `rerun` 步（**任务臂**，`ts=2026-12-24T16:55:39.798Z`）也是 `state:"rerun-not-evaluated" / reason:"rerun-aborted" / durationMs=300141`。⇒ 不是某一臂的偶发，而是**重跑命令本身的载荷**越过了 300s 组 kill 上限。
2. **载荷成本**（2026-12-25 本机、同一棵 develop 树、load≈28 实测）：重跑命令 = `loop.rerun_command` = `bash {worktree}/scripts/test.sh {files}`，而该入口在**显式文件形态**下先跑**完整**的 `run_static_checks()`：
   - 完整静态检查层单独跑 **63.89s**（`bash scripts/test.sh --static-checks` ⇒ `WALL=63.89 s`，82 条 checker）；
   - `.quay` 快照刷新 **≈40s**（12247 files / 3.79GB）；
   - 被点名的两个测试文件本身只有 **8.4s + 0.4s**；
   - 整条重跑命令：**带静态层 78.90s / 不带 51.45s**（同树同 load，`ℹ tests 12 pass 12 fail 0`）。
   记录那一轮机器 load 在 30–61（`.quay/checker-cost.jsonl` 同窗口 `load` median 27.2 / max 61.5）⇒ 78.9s 的载荷在 ~4x 负载放大下越过 300s。
3. **静态层不属于 A/B 的判定对象**：它不是按文件的判据（82 条 whole-store checker）；本轮的完整集合已由 **scoped 门 + 全量 suite**（同一轮的前序步骤）跑过；更关键的是它在重跑里**只能污染**判据——静态层一失败 `test.sh` 就 `set -e` 退出、根本不进 `node --test` ⇒ 一条失败签名都没有 ⇒ A/B 读成 `not-evaluated`（三态没被误读，但结论也读不出）。

修法：`rerunEnv()`（两臂共用的唯一一份 env）带上 `QUAY_TEST_SKIP_STATIC_CHECKS=1` —— `plugin/scripts/runner-static-gate.ts:188` 与 `scripts/test.sh` **早已尊重**的既有取值（nested 0-match/smoke 调用、以及 `plugin/test/ruling-required-wiring.test.mjs` 的单文件跑法都用它）。⛔ 不改 `scripts/test.sh` 的默认行为（交互式 `test.sh <file>` 照旧跑闸），⛔ 不动 300s 看门狗（被中止的重跑必须仍如实落 `not-evaluated`，硬规则 3b），⛔ 不抬 `REFRESH_SNAPSHOT_MAX_BYTES`。
**两臂同开（硬规则 4b）**：`rerunEnv()` 正是任务臂与基线臂两处 `mechSh` 共用的那一份 env；只给一侧加就等于「两臂环境不同 ⇒ 这不是测量」（同型教训见 `worker-fan-in.ts` 该函数上方 HOME 那段注释）。

## Evidence
- **A（负控制，能取假）**：把 `plugin/scripts/worker-fan-in.ts` 的改动 `git checkout --` 掉、只保留新回归测试 ⇒ `node --test --test-name-pattern="rerun-env" plugin/test/worker-fan-in-baseline-red.test.mjs` ⇒ `✖ rerun-env e2e …` / `ℹ pass 0 fail 1` / `AssertionError: the TASK-arm rerun child must carry QUAY_TEST_SKIP_STATIC_CHECKS=1`。恢复改动后同一条 ⇒ `✔`（见 B）。
- **B（正臂）**：带修复跑该测试文件全量 ⇒ `ℹ tests 38 pass 38 fail 0`（`WALL=22.07 s`），其中新增 e2e `✔ rerun-env e2e — BOTH A/B arms' rerun child carries QUAY_TEST_SKIP_STATIC_CHECKS=1`：桩命令把**子进程**看到的开关值写盘，**两臂**文件内容都是 `1`（取不到时桩写 `<unset>` ⇒ 断言红）。
- **C（成本读数，同树同 load）**：`bash scripts/test.sh plugin/test/codex-stage1-spawn-verify.test.mjs packages/quay/test/kernel-regex-escape.test.mjs` ⇒ `WALL=78.90 s`、`ℹ tests 12 pass 12 fail 0`、`EXIT=0`；同一条命令加 `QUAY_TEST_SKIP_STATIC_CHECKS=1` ⇒ `WALL=51.45 s`、`ℹ tests 12 pass 12 fail 0`、`EXIT=0`（**−27.45s / −35%**，并省掉 82 个 checker spawn —— 那正是负载放大面）。静态层单独：`bash scripts/test.sh --static-checks` ⇒ `WALL=63.89 s`、`EXIT=0`。
- **D（AC1 的 develop 侧绿）**：被中断的那次重跑点名的两个文件，在 develop 树上逐文件 `node --test` ⇒ `plugin/test/codex-stage1-spawn-verify.test.mjs` `ℹ tests 6 pass 6 fail 0`（`WALL=8.44 s`）、`packages/quay/test/kernel-regex-escape.test.mjs` `ℹ tests 6 pass 6 fail 0`（`WALL=0.43 s`）；合跑（C 的 12/12）同结论。载体 `reds` 本身为空（本轮 `not-evaluated`，没有已记录红文件可修）。

### 已量化但未修（⛔ 不据为己有，留给下一轮）
`.quay` 快照在 worktree 里仍报 `SNAPSHOT OVER BOUND — 3793466690 bytes > REFRESH_SNAPSHOT_MAX_BYTES=536870912`（exit 3；`scripts/test.sh` 只记 WARNING 继续）。字节几乎全部来自 `.quay/reports`（3.5GB：`runs/**` 1.93GB + `snapshots/**` 1.57GB，合计仅 **458 个文件**）。它是**字节**成因、**不是**刷新耗时成因（刷新 ≈40s 由 **12247 个文件的 exec 数**界定：458/12247 ⇒ 即使剔除也只省 ~1.5s）；而且 `runs/<runId>/run.json` 正是 GOAL-920 / AC-1004 那条**生产载体判据**在 worktree 里要解引用的对象 ⇒ 直接从快照剔除会让该判据在 worktree 里假红。故本轮**只记录读数、不动快照策略**；正本修法需按 `gap-refresh-worktree-snapshot-copies-retention-archive` 的先例单独裁定。

## ADR-007 暗轴
该轴仍暗,理由:本任务只改 fan-in 重跑子进程携带的一个环境变量（两臂同一份 env）与一条 e2e 回归测试，不新增或删除模块边界、不触碰 packages/ 的依赖结构，因此没有可测的 L_D/L_G 增量。

## Touches
- tasks/gap-develop-baseline-fix-20261224t1338z.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in-baseline-red.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）
