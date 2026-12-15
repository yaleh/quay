---
id: gap-checker-mutation-precondition-three-state
title: casePrecondition 把 spawn 失败/信号杀当成「syntax error」——spawnSync 的 status:null
  与「bash 解析不了」同形，且无重试
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象（直接量，2026-12-14，run 49288369795 `:2034`）**：
`  - workflow-runner-self-hosted-check  (bash -n rejected the case file (syntax error))`
——原因串**没有** `: <stderr 尾行>` 后缀。同一 case 文件在同一 commit 上本地 `bash -n` **exit 0**、整个 `--run --json` 全 pass（`not_evaluated: []`）。

**机制（硬规则 3b：读不懂输入时不得返回与具体故障同形的值）**：`plugin/scripts/checker-mutation-check.ts:362-366`：
```
const r = spawnSync("bash", ["-n", casePath], { encoding: "utf8" });
if (r.status !== 0) {
  const why = ((r.stderr ?? "").trim().split("\n").pop() ?? "").trim();
  return `bash -n rejected the case file (syntax error)${why ? `: ${why}` : ""}`;
}
```
`spawnSync` 在**进程起不来**（EAGAIN/ENOMEM）或**被信号杀死**时返回 `status: null`，且 `stderr` 为空。`null !== 0` 为真 ⇒ 三种互不相容的成因（解析失败 / 起不来 / 被杀）被压成同一个**具体故障名**「syntax error」，而空 stderr 正是「它根本没解析」的证据。⇒ 读日志的人被送去查一个不存在的语法错误。

**同一次 run 的旁证**：同一静态相位里有两个 `node` 子进程 `Aborted (core dumped)`（见 `tasks/gap-checker-mutation-fanout-bound.md`），说明该环境确实会发生子进程起不来/被杀。

**另一半（可观测性）**：所有 mutation case 都把子进程输出重定向到 `/dev/null 2>&1`（例：`plugin/scripts/checker-mutation-cases/dispatch-record-fingerprint-reason-check.sh:29`、`…/direct-to-develop-bypass-check.sh:54`），于是崩溃的首行（V8 的 `FatalProcessOutOfMemory` / `Failed to reserve virtual memory` / 其他断言）在生产上**永远读不到**。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-not-evaluated-harness-third-state.md`（done）确立的是**退出码词汇表**（3 = NOT-EVALUATED），`tasks/gap-ac69-malformed-record-exits-3-and-passes-the-static-gate.md`（done）确立的是「已读到但结构非法 ⇒ 1」。两条都不涉及**成因归因**：本条问的是「这次没评估成，到底是哪一种」。`tasks/gap-checker-mutation-fanout-bound.md`（本轮同批）修的是根因（扇出），本条修的是**根因消失后仍然存在的错误标注**（同样的 spawn 失败还会以同样的错误名字出现）。

## Plan

1. **三态归因**：`casePrecondition` 改为显式分支——`r.error` ⇒ `spawn-failed(<r.error.code>)`；`r.signal` ⇒ `killed-by(<signal>)`；仅当 `status !== 0` **且** stderr 非空 才是 `syntax error: <尾行>`；`status === 0` ⇒ `null`（可评估）。
2. **有界重试**：spawn 失败/被信号杀死是**环境属性**，不是 case 文件的属性 ⇒ 重试 N 次（N 小且具名，例如 3），全部失败才落到该状态；重试次数与每次的错误码写进原因串。
3. **不再吞输出**：mutation case 的子进程调用改为捕获输出；非零退出时回显最后 N 行（N 小，例如 20）到 stderr，使崩溃首行进入 CI 日志。
4. **⛔ 不放宽**：不得把「起不来」改成 pass；三种状态仍然都不等于「评估过且合格」。

## AC

- [x] AC1（能取假，正臂）：一个 runnable 的 fixture 让 `bash` 不可执行（例如把 `PATH` 指向一个空目录，或用不可执行的同名 shim），`casePrecondition` 返回的原因**包含** `spawn-failed` 且**不含** `syntax error`。贴出返回值。
    - 读数（`node --test --test-reporter=tap plugin/test/checker-mutation-check.test.mjs`，test `precondition AC1`）：`spawn-failed(ENOENT) after 3 attempts (spawn-failed(ENOENT); spawn-failed(ENOENT); spawn-failed(ENOENT))`。case 文件是**合法**的（只把 `PATH` 指向空目录），故 `spawn-failed` 命中、`syntax error` 0 命中。
- [x] AC2（能取假，负控制）：一个真正含语法错误的 case 文件，返回值包含 `syntax error` 且带 stderr 尾行。贴出返回值。
    - 读数（同上文件，test `precondition AC2`）：`bash -n rejected the case file (syntax error): /tmp/cmc-pre-syntax-bnOUgx/broken-case.sh: line 4: syntax error: unexpected end of file` —— 冒号后是 bash **自己**的 stderr 尾行（逐字），且不含 `spawn-failed` / `killed-by`。
- [x] AC3（重试可观测）：fixture 让子进程**第一次**被杀、**第二次**成功，断言最终判为可评估，且原因/计数里能看到重试发生过。贴出读数。
    - 读数（同上文件，test `precondition AC3`）：`reason=null attempts=2` —— 次数取自 fixture 侧（PATH 上的 bash shim 每次调用落一行到 `attempts.log`，即**子进程侧**的计数，不是被测程序自报），第一次 `kill -KILL $$`、第二次 exec 真 bash ⇒ 判定为可评估且重试确实发生。
    - 耗尽臂（test `precondition AC3b`）：`killed-by(SIGKILL) after 3 attempts (killed-by(SIGKILL); killed-by(SIGKILL); killed-by(SIGKILL))`，`attempts=3` —— 有界预算 ∈ 原因串，且仍不是 `syntax error`。
- [x] AC4（生产载体，本地可跑）：在**本任务的 worktree 内**跑一次本地静态相位（`bash scripts/test.sh --static-checks`，非 fixture、非合成日志），其日志里任何一个失败 case 都带得回子进程 stderr 尾行（`grep -A3 'MUTATION .*not-evaluated' <log>`），而不是只有 `Aborted (core dumped)` 一行；贴出命令、日志路径与命中行。
    - (i) 规定的那一次运行：worktree 内 `bash scripts/test.sh --static-checks` → `/tmp/ac4-static-phase.log`，`EXIT:0`，`^MUTATION` **94** 行，`MUTATION .*not-evaluated` **0 命中** ⇒ 这台机器的本地静态相位**没有任何未评估 case**（2026-12-14 CI 那次的成因是环境性的，健康机上分母为 0）。如实记录：这一条光靠 (i) 取不到假。
    - (ii) 取假臂（同一生产程序 + 同一批真实 case，把 CI 那次真实故障——bash 生不出来——施加其上；无 fixture、无合成日志）：`env PATH=/tmp/cmc-nopath <node> --experimental-strip-types plugin/scripts/checker-mutation-check.ts --repo-root . --check --only dispatch-record-fingerprint-reason-check,direct-to-develop-bypass-check` → `/tmp/ac4-fault-arm-after.log`（exit 3）。`grep -A3 'MUTATION .*not-evaluated'` **2 命中**，每条紧跟 `reason: spawn-failed(ENOENT) after 3 attempts (spawn-failed(ENOENT); spawn-failed(ENOENT); spawn-failed(ENOENT))` + `subprocess output: (empty …)`。
    - (ii-b) 同故障在**未改代码**（主检出 base 版）上：`/tmp/ac4-fault-arm-before.log`，同一 grep 的 2 命中只有 `MUTATION …: not-evaluated` 两行、其下无 reason 无尾行；原因只出现在汇总块且是错的 `(bash -n rejected the case file (syntax error))` —— 正是本条要消灭的读数。
    - (iii) Plan 3 的子进程尾行（同一生产程序，`PATH=/usr/bin:/bin`：有 bash、无可用 node）：`/tmp/ac4-casetail-after.log` 的 `── subprocess failed (exit 9): … ──` + `node: bad option: --experimental-strip-types`；未改代码上同一命令（`/tmp/ac4-casetail-before.log`）只有 `baseline WRITE failed (writer always-fails?)`，成因不可见。
- [x] AC5（回归）：`node --test plugin/test/checker-mutation-check.test.mjs` 与 `plugin/test/checker-mutation-check-characterization.test.mjs` 全绿。
    - 读数：前者 `# tests 23 / # pass 23 / # fail 0`（含本条新增的 6 个 precondition/详细块测试）；后者 `# tests 15 / # pass 15 / # fail 0`。

## DoD

「起不来 / 被杀 / 解析失败」三者在输出里可区分；spawn 失败有有界重试；失败 case 的 stderr 尾行进入 CI 日志；AC1–AC5 全勾且各附实测读数。

## Touches

- tasks/gap-checker-mutation-precondition-three-state.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-mutation-cases/dispatch-record-fingerprint-reason-check.sh
- plugin/scripts/checker-mutation-cases/direct-to-develop-bypass-check.sh
- plugin/test/checker-mutation-check.test.mjs
- plugin/test/checker-mutation-check-characterization.test.mjs

## Evidence

**落地内容（commit 934f74c7f，分支 `task/gap-checker-mutation-precondition-three-state`）**：

1. `casePrecondition` 显式四分支：`spawn-failed(<code>)` / `killed-by(<signal>)` / `bash -n rejected the case file (syntax error): <尾行>`（仅当 bash **跑了并点名**）/ `bash -n exited <n> without naming anything`（静默非零，⛔ 不再冒充语法错误）。环境性两态按具名固定预算 `PRECONDITION_MAX_ATTEMPTS=3` 重试，原因串带次数与每一次的结果。
2. 失败 verdict 的相邻诊断块 `verdictDetailLines`：`MUTATION …: not-evaluated|error` 之后紧跟 `reason:` + 该 case 捕获输出的最后 `VERDICT_DETAIL_TAIL_LINES=20` 行 —— 让 `grep -A3 'MUTATION .*not-evaluated'` 成为真读数；`--json` 新增 `not_evaluated_reasons`（此前机器可读载体比人读的还穷）。
3. `dispatch-record-fingerprint-reason-check.sh` / `direct-to-develop-bypass-check.sh` 的 `/dev/null 2>&1` 换成 `run_captured`：非零退出时把最后 20 行回显到 stderr（退出码语义不变）。
4. ⛔ 未放宽：起不来/被杀仍未「评估过且合格」（exit 3 NOT-EVALUATED），violation 优先级不变。

**同族未覆盖点（硬规则 5b，如实报数）**：`grep -rln 'dev/null' plugin/scripts/checker-mutation-cases/` = **83/94** 个 case 仍把子进程输出丢掉；本任务的 `## Touches` 只点名其中 2 个，其余 81 个的同类改动**未在本条落地**（跨 81 个 case 的协议改造超出本条范围；机制层的相邻诊断块已覆盖「case 输出被丢弃后仍读不到成因」的一半，另一半需要单独立案）。

该轴仍暗,理由:本条只改错误归因与可观测性，未新增/搬动任何模块、包或 import 边，依赖结构与上帝包读数在结构上不动，故 L_D/L_G 无新读数可取。

## Needs-Human

**执行 2026-12-14T13:48:50.835Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（生产载体）：改动落地后，一次 CI 静态相位的日志里任何一个失败 case 都带得回子进程 stderr 尾行（`gh run view <id> --log | grep -A3 'MUTATION .*not-evaluated'`），而不是只有 `Aborted (core dumped)` 一行。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
## Needs-Human

**执行 2026-12-15T07:43:36.809Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（生产载体，本地可跑）：改动落地后，一次**本地静态相位**运行（`bash scripts/test.sh --static-checks`，非 fixture、非合成日志）的日志里，任何一个失败 case 都带得回子进程 stderr 尾行（`grep -A3 'MUTATION .*not-evaluated' <log>`），而不是只有 `Aborted (core dumped)` 一行；在该轮 Evidence 里贴出命令、日志路径与命中行。CI 上的同一读数作为附注，不阻塞完成。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
