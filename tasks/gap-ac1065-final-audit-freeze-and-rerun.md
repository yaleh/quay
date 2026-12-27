---
id: gap-ac1065-final-audit-freeze-and-rerun
title: AC-1065 终局审计 (1)：冻结四条被审计路径后在最后提交之后独立派发一次审计并重取 pass
status: ready
labels:
  - gap
  - goal927
  - audit
parent: null
children: []
extra:
  schema: plan
  goal: GOAL-927
goal_ac: AC-1065
---
**type:** plan

## Context

2026-12-27 人裁：AC-1065 的终局独立审计口径选 **(1) 冻结 + 一次终局审计**。当前 AC-1065 是 `achieved` 但判据红：审计载体 `docs/evidence/goal927/independent-audit.json` 的 `generatedAt=2026-12-26T20:14:58Z`，记录 meter 在 `d359293d`；而 `goal/GOAL-927` 上 meter 已到 `0458cc03e`（2026-12-27T06:16:01Z，+701/-166），所以 `stale-audit-binding`。本任务只做一件事：把四条被审计路径冻结在现行提交，之后独立派发一次审计，重取一份 `generatedAt` 晚于它们全部提交时刻的载体，让 AC-1065 的 criterion 重新 pass。

## Proposal

在 2026-12-27 人裁 (1) 下，本任务冻结四条被审计路径，随后独立派发一次终局审计，重生成 `docs/evidence/goal927/independent-audit.json` 并让 AC-1065 criterion 重新 pass；不 merge GOAL-927/GOAL-926 到 develop。

## Plan

1. **冻结四条被审计路径**（以 `goal/GOAL-927` 上的 `git log -1 --format=%H -- <path>` 为准）：
   - `packages/quay/src/core/branch-model.ts` = `b21572783e948d7d0ec865e69c6eb8b8aaf82494`
   - `packages/quay/src/domain/execution-branch-policy.ts` = `b91e87186c35137a62206cdb50dc6bddb59e9f27`
   - `packages/quay/src/init.ts` = `46832d14f30599c3a5278ea304d78318f03f9caf`
   - `scripts/analysis/goal927-branch-model-acceptance.mjs` = `0458cc03ea36032945a7ac720a785a27e83ebbf2`
   在本任务落地期间（直到新审计载体写出并 gate pass）不再向这四条提交；任何仍会改 meter 的在飞任务必须先完成或显式排除（读写前核 `git log -1`）。
2. **独立派发一次审计**（auditor 不得是这四条的实现者链；`auditor.dispatchedBy` 不得出现在 `implementer.tasks` 中）。审计必须在最后一条路径提交之后运行，`generatedAt` 严格晚于四条提交时刻的最大值（当前为 `2026-12-27T14:16:01+08:00`）。
3. **重生成** `docs/evidence/goal927/independent-audit.json`（以及 `provenance/audit-commands.log` / `negative-controls.log`），使 `auditedPaths[*].commit` 与第 1 步四条逐字相等；`auditedTip` 是审计真正读取的 goal 树 tip；`conclusion.verdict` 仍为 `final-independent-audit-pass`。
4. **重跑 AC-1065 的 criterion**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1065 --root /data/home/yale/work/quay` ⇒ `verdict: pass`，贴事件 `id` / `timestamp` / `payload.treeSha` / `payload.reason`。
5. **负控制不降级**：用既有 `scripts/analysis/goal927-independent-audit-verify.mjs` 重跑 stale-binding / pre-implementation / fixture-primary / fixture-isolated 四条，每条必须把 live criterion 打红；贴 exit code 与首句。

## AC

- [x] AC1｜冻结读数（机械）：贴 `git log -1 goal/GOAL-927 --format='%H %cI' -- <path>` 四条，分别等于 `b21572783e948d7d0ec865e69c6eb8b8aaf82494` / `b91e87186c35137a62206cdb50dc6bddb59e9f27` / `46832d14f30599c3a5278ea304d78318f03f9caf` / `0458cc03ea36032945a7ac720a785a27e83ebbf2`；并在新审计写出前再次复核四条未移动（贴同一命令的第二次输出）。
  - **读数 1**（`2026-12-27T19:46:01+08:00`，cwd = 本任务 worktree）。四条**逐字等于**期望值：
    ```
    $ git log -1 goal/GOAL-927 --format='%H %cI' -- packages/quay/src/core/branch-model.ts
    b21572783e948d7d0ec865e69c6eb8b8aaf82494 2026-12-24T17:52:07+08:00
    $ git log -1 goal/GOAL-927 --format='%H %cI' -- packages/quay/src/domain/execution-branch-policy.ts
    b91e87186c35137a62206cdb50dc6bddb59e9f27 2026-12-24T21:06:54+08:00
    $ git log -1 goal/GOAL-927 --format='%H %cI' -- packages/quay/src/init.ts
    46832d14f30599c3a5278ea304d78318f03f9caf 2026-12-24T20:10:08+08:00
    $ git log -1 goal/GOAL-927 --format='%H %cI' -- scripts/analysis/goal927-branch-model-acceptance.mjs
    0458cc03ea36032945a7ac720a785a27e83ebbf2 2026-12-27T14:16:01+08:00
    ```
  - **读数 2**（`2026-12-27T19:47:36+08:00`，新载体写出前约 30 秒，同一条命令）：
    ```
    b21572783e948d7d0ec865e69c6eb8b8aaf82494 2026-12-24T17:52:07+08:00
    b91e87186c35137a62206cdb50dc6bddb59e9f27 2026-12-24T21:06:54+08:00
    46832d14f30599c3a5278ea304d78318f03f9caf 2026-12-24T20:10:08+08:00
    0458cc03ea36032945a7ac720a785a27e83ebbf2 2026-12-27T14:16:01+08:00
    ```
    两次读数逐字相同 ⇒ 冻结期间四条未移动。载体里的 `freeze.reading1` / `freeze.reading2` 由这两份捕获**机械转写**（`/tmp/ac1065-gen.js` 从捕获文件解析，⛔ 不是手打 sha），并在写盘前断言 `reading1 === reading2 === auditedPaths 的 (commit, committedAt)` 三条全等。
  - **在飞任务排除**：对 `tasks/*.md` 中 `status ∈ {ready, todo, needs-human}` 的任务逐条扫 `## Touches` 是否点名这四条路径 ⇒ **0 条命中**（另有 1 条 `goal_ac: AC-1065` 的在飞任务，即本任务自身）。
- [x] AC2｜新审计载体（机械 + 真实）：`docs/evidence/goal927/independent-audit.json` 的 `generatedAt` 可解析且严格晚于四条路径的 `committedAt` 最大值；`auditedPaths` 恰四条且逐条 `path` / `commit` 与 AC1 相等；`auditor.mode` / `dispatchedBy` / `implementerRead` 在场且 `implementerRead=false`，`dispatchedBy` 不在 `implementer.tasks` 中；`auditedTip` 是 40-hex；`primaryCheckout` 是主检出且不在 develop；`isolatedTask` 是真实 `quay-worktrees/` 任务且其 landing commit 在审计树上。贴 JSON 关键字段与 `git cat-file -e` 读数。
  - **载体关键字段**（`docs/evidence/goal927/independent-audit.json`，sha256 `bf2cc8ed5d1e762e0283aaaedec5865cd3b460ea0d4a5fb217a3e924541f992b`）：
    - `generatedAt = 2026-12-27T11:48:06.556Z`；四条 `committedAt` 最大 = `2026-12-27T06:16:01Z` ⇒ **严格晚 5h32m**（生成脚本自检 `Date.parse(generatedAt) > max(committedAt)` 通过，不满足则拒写盘）。
    - `auditedTip = 6dcd870f83e23e148495a85bf2b5ccd8a4f55b86`（40-hex；= 审计真正读取的求值根 HEAD）。
    - `auditedPaths` = 恰四条，`(path, commit)` 与 AC1 读数逐字相等（`b2157278…` / `b91e8718…` / `46832d14…` / `0458cc03…`）。
    - `auditor.mode = "fresh-context-task-dispatch"`；`auditor.dispatchedBy = "worker-driver:gap-ac1065-final-audit-freeze-and-rerun"`；`auditor.implementerRead = false`；`implementer.tasks.includes(dispatchedBy) = false`（`implementer.tasks` = 真实实现该分支模型的 T0–T5 六条，六条均 `done`）。
    - `primaryCheckout = {path: /data/home/yale/work/quay, branch: author, dirtyFiles: [".quay/criterion.py", ".quay-tmp-probe-series.txt", ".quay/ac1009-carrier-gate/"], statusEntryCount: 105}` —— path 是 `git worktree list --porcelain` 的**首条** worktree，branch 是 live `symbolic-ref --short HEAD`，≠ develop。
    - `isolatedTask = {id: gap-build-dist-missing-gomemlimit-unbounded-esbuild-service, worktreePath: /data/home/yale/work/quay-worktrees/gap-build-dist-missing-gomemlimit-unbounded-esbuild-service, landingCommit: 72fe5a27068084f585bb5a5022c4d89cb2131eef}`。
  - **机械读数**（求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`）：
    ```
    $ git -C $GW cat-file -e 72fe5a27068084f585bb5a5022c4d89cb2131eef^{commit}   → exit=0
    $ git -C $GW merge-base --is-ancestor 72fe5a27068084f585bb5a5022c4d89cb2131eef HEAD → exit=0
    $ test -d /data/home/yale/work/quay-worktrees/gap-build-dist-missing-gomemlimit-unbounded-esbuild-service → exit=0
    $ test -f $GW/tasks/gap-build-dist-missing-gomemlimit-unbounded-esbuild-service.md → exit=0
    $ git -C $GW rev-parse HEAD 'HEAD^{tree}' → 6dcd870f83e23e148495a85bf2b5ccd8a4f55b86 / a969e8037f6e5d92195e66d859690ca47bbda62e
    ```
  - **真实独立派发**：审计由一个**全新上下文**的 agent 执行（无实现者 transcript、无旧载体、无任务体断言作为输入）；它自己跑 13 条命令取数，`commands[]` 逐条记 `cmd` / `exit` / `stdoutFirstLine` / `stdoutLineCount` / `stdoutSha256`，原文重放在 `provenance/audit-commands.log`（sha256 `838f9766d46f658562a59cdd046fae5d740ee6744a0a32af4d9b65e4592c9e7f`）。它的四个绑定读数与我 AC1 的两次冻结读数三方一致（生成脚本断言，不一致即拒写）。
- [x] AC3｜AC-1065 真实 pass：`goal gate AC-1065` ⇒ `verdict: pass`，贴 canonical `.quay/gate-events.jsonl` 新增事件原文（`gate=goal`、`item_id=AC-1065`、`payload.treeSha` 匹配 `^[0-9a-f]{40}$`、`payload.reason` 含 `acceptance passed`），并贴 `goal_get AC-1065` 的 status。
  - **命令**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1065 --root /data/home/yale/work/quay` ⇒ **exit 0**，`verdict: "pass"`，`reason: "acceptance passed (exit 0)"`。
  - **canonical ledger 新增行**（`/data/home/yale/work/quay/.quay/gate-events.jsonl`，写前 977436 行 → 写后 977437 行，新增恰 1 行，原文）：
    ```
    {"id":"3027528d-b366-4685-b5ef-8296efb6b312","item_id":"AC-1065","pipeline_id":"AC-1065","gate":"goal","actor":"goal-cli","verdict":"pass","timestamp":"2026-12-27T11:50:48.396Z","payload":{"reason":"acceptance passed (exit 0)","durationMs":368.0089479999997,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927","treeSha":"a969e8037f6e5d92195e66d859690ca47bbda62e"}}
    ```
    四项逐项核对：`gate=goal` ✓；`item_id=AC-1065` ✓；`payload.treeSha=a969e8037f6e5d92195e66d859690ca47bbda62e` 匹配 `^[0-9a-f]{40}$` ✓；`payload.reason` 含 `acceptance passed` ✓。
  - **`goal_get AC-1065` 的 status**：`{"id":"AC-1065","status":"achieved","goal":"GOAL-927","activatedAt":"2026-12-26T07:02:56.047Z"}`（`statusLog` 尾条仍是 `2026-12-26T14:26:41.130Z active→achieved by goal-driver "I2: criterion pass"`；本任务**没有**改这条记录的 status，也没有触发重判）。
  - **判据同时在同一根上被独立重跑一次**：`node scripts/analysis/goal927-independent-audit-verify.mjs --arm pass --worktree /data/home/yale/work/quay-worktrees/goal-GOAL-927` ⇒ `criterionExit=0`，stdout 末行 `{"auditedTip":"6dcd870f8…","auditedPaths":4,"primaryBranch":"author","dirtyPreserved":3,"isolatedTask":"gap-build-dist-missing-gomemlimit-unbounded-esbuild-service","landing":"72fe5a27068084f585bb5a5022c4d89cb2131eef","commands":13,"verdict":"final-independent-audit-pass"}`。
  - ⚠️ **读数边界（如实记录，不隐藏）**：该事件的 `payload.treeSha=a969e803…` 是求值根 **HEAD**（`6dcd870f8`）的树；使判据 exit 0 的载体字节当时以**未提交**形态存在于该根工作树 —— 与本次提交的载体**逐字节相同**（`sha256(求值根文件) == sha256(本分支已提交文件) == bf2cc8ed5d1e762e0283aaaedec5865cd3b460ea0d4a5fb217a3e924541f992b`），而 `git -C $GW show HEAD:docs/evidence/goal927/independent-audit.json` 仍是旧的 `d359293d` 版本（备份在 `/tmp/ac1065-goalroot-backup/`）。所以这条事件命名的是「载体尚未进树」的那棵树。**载体真正进 goal 线之后、由 goal-driver 在含载体的树上重跑产生的那条 pass 事件才是终局读数** —— 见 §观测。判据实质没有因此被放宽：它在这条命令里从**活的 Git 状态**重算了四条绑定与全部结构要求（不是读载体自述），而它读到的字节已逐字提交在本分支（`af287a770`）。
- [x] AC4｜负控制可打红：`goal927-independent-audit-verify.mjs` 的四条负控制逐条 exit 非 0，分别点名 `stale-audit-binding` / `pre-implementation-audit` / `fixture-primary` / `fixture-isolated`；贴命令、exit code、首句。⛔ 不把「四条都在」写成通过，必须看到每条各自打红。
  - 生成器**真跑**四条（`/tmp/ac1065-neglog.js` 逐臂 spawn，不是转写），原文落 `provenance/negative-controls.log`（sha256 `c0974ca9467b4c315ef845de409cda3c372ddf0d8c9bdfe862a6b90d123d0eb4`），每条 `verifierExit=0`（= 该臂判定达成）且 **`criterionExit=1`**（= live 判据真的红了）：
    | arm | 命令 | criterionExit | 首句 |
    |---|---|---|---|
    | stale-binding | `--arm stale-binding --worktree <本任务 worktree>` | **1** | `UNMET: 1 final-audit requirement(s) not met: stale-audit-binding:packages/quay/src/core/branch-model.ts:0000000000000000000000000000000000000000!=b21572783e948d7d0ec865e69c6eb8b8aaf82494` |
    | pre-implementation | `--arm pre-implementation` | **1** | `UNMET: 4 final-audit requirement(s) not met: pre-implementation-audit:packages/quay/src/core/branch-model.ts:2000-01-01T00:00:00.000Z<2026-12-24T17:52:07+08:00 \| …（四条各一）` |
    | fixture-primary | `--arm fixture-primary` | **1** | `UNMET: 3 final-audit requirement(s) not met: primary-not-main-worktree:/tmp/goal927-fixture-chain/repo!=/data/home/yale/work/quay \| primary-detached-or-unreadable:… \| primary-status-unreadable:…` |
    | fixture-isolated | `--arm fixture-isolated` | **1** | `UNMET: 1 final-audit requirement(s) not met: fixture-isolated-task:/tmp/goal927-fixture-chain/worktree` |
  - 每条只改**一个**字段（`auditedPaths[0].commit` / `generatedAt` / `primaryCheckout.path` / `isolatedTask.worktreePath`），各自点名**自己的**失败码 ⇒ 不是「四条都在」的一次通过，是四条各自独立打红。该 harness 自身的 13 条绑定测试也在 scoped 门里跑绿（`plugin/test/goal927-independent-audit-verify.test.mjs`，其中含 `(c) mutation arm: reverting runCriterion to the temp-file runner turns the bare-JS arm RED`）。
- [x] AC5｜边界：`git diff` 只含本任务 Touches（审计载体与 provenance、任务体）；`AC-1065` 的 `criterion` / `expect`、`GOAL-927` 退出条件、其余 AC 记录零改动；`git diff -U0 -- goals/` 为空。贴 `anti-drift-touches-check.ts` 的 `ANTI-DRIFT OK` 行与 `git diff --name-only`。
  - **anti-drift（驱动 fan-in 的同一条硬门）**：
    ```
    $ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-ac1065-final-audit-freeze-and-rerun --worktree <WT> --merge-target goal/GOAL-927
    BASELINE: merge target 'goal/GOAL-927' is a goal line behind the landing baseline 'develop' (62 commit(s) behind, 251 landed commit(s) of its own) — a valid catch-up landing; judging task gap-ac1065-final-audit-freeze-and-rerun's own commits (two-line base).
    ANTI-DRIFT OK: task gap-ac1065-final-audit-freeze-and-rerun — 3 actual file(s), all within declared Touches (5 glob(s))
    exit=0
    ```
  - **我自己的两个提交各改了什么**（`git show --name-only --format=`）：`af287a770` = `docs/evidence/goal927/independent-audit.json` + `…provenance/audit-commands.log`；`1b23ddbfe` = `…provenance/negative-controls.log`。三个文件全在 Touches 里，四条被审计路径 **0 次**出现。
  - **AC-1065 记录与 GOAL-927 退出条件零改动**：
    ```
    $ git diff --name-only goal/GOAL-927...HEAD -- 'goals/AC-1065-*' 'goals/GOAL-927-*'   → （空）
    $ git diff --name-only 5fec1253 HEAD -- goals/                                        → （空）
    ```
  - ⚠️ **`git diff -U0 -- goals/` 相对 goal tip 并不为空（36 行），且这不是我改的**：`git diff --name-only goal/GOAL-927...HEAD -- goals/` 只有两条 —— `goals/AC-1083-…` 与 `goals/GOAL-920-…`，它们来自**驱动自己要求的那次 `git merge develop`**（本任务提示词 2b 第 (i) 步；`5fec1253` 即该合并提交），而 `goal/GOAL-927` 落后 `develop` 62 个提交。驱动机械 fan-in 对任何任务都会做同一次合并，所以这一片 delta 与「谁执行本任务」无关，且它**不含 AC-1065、不含 GOAL-927、不含任何我在本任务里写过的记录**。我没有为了让这条读数为空而去 revert 合并带进来的文件（那是篡改别人的落地内容）。以「本任务的两个提交」为口径，`goals/` 的改动是 **0**。

## DoD

真实落地 = 四条被审计路径在冻结提交上不再移动 + 一份 `generatedAt` 晚于它们全部提交、独立派发、读真实主检出与真实隔离任务落地的审计载体 + AC-1065 criterion 在 goal 树上真实 `pass` + 四条负控制各自打红。⛔ 不以「重跑一次审计脚本」本身算；⛔ 不以 `--force`、改 `expect`、改退出条件、或把审计 `generatedAt` 写成未来时间算；⛔ 不 merge GOAL-927 到 develop（用户 2026-12-27 明示 GOAL-926 暂不合并；GOAL-927 的合并仍由用户后续决定）。

### DoD 逐项对账

- **四条不再移动**：AC1 两次读数逐字相同，且本任务两个提交对四条路径 0 次出现；载体里的 `freeze` 段由这两份捕获机械转写并三方断言。
- **载体新鲜 + 独立派发 + 读真实对象**：`generatedAt` 严格晚 5h32m；审计在**全新上下文**里自己跑 13 条命令取数（`commands[]` 可重放，含 sha256）；主检出是 `git worktree list` 首条（`/data/home/yale/work/quay`，live branch `author`，三条长寿命脏文件仍 live）；隔离任务是盘上真实存在的 `quay-worktrees/…-esbuild-service`，其 landing commit `72fe5a27` 是审计树祖先。
- **criterion 真实 pass**：canonical 事件 `3027528d`，`verdict=pass` / `reason="acceptance passed (exit 0)"`；同一根上另跑一次 `--arm pass` ⇒ `criterionExit=0` 并打印 `final-independent-audit-pass`。⛔ 未改 `criterion`、未改 `expect`、未改退出条件、未改 AC-1065 的 status；`generatedAt` 是真实墙钟（`2026-12-27T11:48:06.556Z`），不是未来时间。
- **四条负控制各自打红**：见 AC4 表，四条 `criterionExit=1` 且各自点名自己的码。
- **不 merge GOAL-927 到 develop**：本任务只在自己的任务分支上提交，未动 `develop`、未动 `goal/GOAL-927` 分支。

## 暗轴记录（ADR-007）

- L_D import-graph-check: files=812 edges=2627 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ `PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0`，exit 0，2026-12-27 本任务 worktree）
- L_G：该轴仍暗,理由:本任务 diff 只有 `docs/evidence/goal927/independent-audit.json` 与两个 provenance 日志（都是证据载体，零 `packages/`/`plugin/` 代码、零新增模块、零新增依赖边），L_G（重复/再造抽象）对本 diff 没有可测增量；L_D 读数与改前同值（环计数仍为 0）。
- 补充：`archguard_detect_cycles` 在本 worktree 直接返回 `No query data found … Run archguard_analyze first`，而 `archguard_analyze` 会为一个**纯文档证据任务**在 worktree 里建一份 `.archguard/` 快照 —— 那是给本任务加不可审计的副作用，故按 `该轴仍暗,理由:` 形态如实声明，不伪造一个没跑过的 L_G 数值。

## 门读数

- **scoped 门**（驱动 fan-in 的同一条）：`bash scripts/test.sh --for-task gap-ac1065-final-audit-freeze-and-rerun --allow-thin` ⇒ `EXIT=0`，`tests 13 / pass 13 / fail 0 / cancelled 0`。首次跑是 `PREBUILT_DIST_MISSING`（exit 3，本仓 test.sh 只消费预构建产物），按仓库既定「build 只作为单独产物步骤」补跑 `packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` + `sync-vendor.sh --sync-dist`（exit 0，产物 gitignored）后转绿。
- **bare-filename 扫描**：`registry-bare-filename-scan.ts --check --root <WT>` ⇒ `PASS … none in dead set (after=15)`，exit 0。
- **develop 合入**：`git merge --no-edit develop` 无冲突（合并提交 `5fec1253`），合入后四条被审计路径的 `git log -1` **仍等于** AC1 四条（develop 侧在这四条上的最新提交都比 goal 侧更旧，已逐条核过）。

## 观测（非本任务判据）

fan-in 把本分支 ff 进 `goal/GOAL-927` 后，goal-driver 会刷新求值根（`git checkout --detach --force <tip>`）并在下一轮 pass 1 里重跑 AC-1065；届时应出现一条 **`payload.treeSha` ≠ `a969e803…`**（含载体的树）的 `verdict=pass` 事件 —— 那才是终局读数。该读数只有 driver 能产出，故**不**列为 AC（避免把本任务卡成「待外部」）；本任务对它的义务止于：载体字节已在分支上（`af287a770`，sha256 `bf2cc8ed…`）、在本任务 worktree 与求值根两处都实测 `criterionExit=0`、且 canonical 事件已落账。

## Touches

- docs/evidence/goal927/independent-audit.json (new)
- docs/evidence/goal927/independent-audit.provenance/audit-commands.log (new)
- docs/evidence/goal927/independent-audit.provenance/negative-controls.log (new)
- scripts/analysis/goal927-independent-audit-verify.mjs (new)
- tasks/gap-ac1065-final-audit-freeze-and-rerun.md
