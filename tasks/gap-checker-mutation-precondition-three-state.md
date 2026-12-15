---
id: gap-checker-mutation-precondition-three-state
title: casePrecondition 把 spawn 失败/信号杀当成「syntax error」——spawnSync 的 status:null
  与「bash 解析不了」同形，且无重试
status: needs-human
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

- [ ] AC1（能取假，正臂）：一个 runnable 的 fixture 让 `bash` 不可执行（例如把 `PATH` 指向一个空目录，或用不可执行的同名 shim），`casePrecondition` 返回的原因**包含** `spawn-failed` 且**不含** `syntax error`。贴出返回值。
- [ ] AC2（能取假，负控制）：一个真正含语法错误的 case 文件，返回值包含 `syntax error` 且带 stderr 尾行。贴出返回值。
- [ ] AC3（重试可观测）：fixture 让子进程**第一次**被杀、**第二次**成功，断言最终判为可评估，且原因/计数里能看到重试发生过。贴出读数。
- [ ] AC4（生产载体，本地可跑）：改动落地后，一次**本地静态相位**运行（`bash scripts/test.sh --static-checks`，非 fixture、非合成日志）的日志里，任何一个失败 case 都带得回子进程 stderr 尾行（`grep -A3 'MUTATION .*not-evaluated' <log>`），而不是只有 `Aborted (core dumped)` 一行；在该轮 Evidence 里贴出命令、日志路径与命中行。CI 上的同一读数作为附注，不阻塞完成。
- [ ] AC5（回归）：`node --test plugin/test/checker-mutation-check.test.mjs` 与 `plugin/test/checker-mutation-check-characterization.test.mjs` 全绿。

## DoD

「起不来 / 被杀 / 解析失败」三者在输出里可区分；spawn 失败有有界重试；失败 case 的 stderr 尾行进入 CI 日志；AC1–AC5 全勾且各附实测读数。

## Touches

- tasks/gap-checker-mutation-precondition-three-state.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-mutation-cases/dispatch-record-fingerprint-reason-check.sh
- plugin/scripts/checker-mutation-cases/direct-to-develop-bypass-check.sh
- plugin/test/checker-mutation-check.test.mjs
- plugin/test/checker-mutation-check-characterization.test.mjs
## Needs-Human

**执行 2026-12-14T13:48:50.835Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（生产载体）：改动落地后，一次 CI 静态相位的日志里任何一个失败 case 都带得回子进程 stderr 尾行（`gh run view <id> --log | grep -A3 'MUTATION .*not-evaluated'`），而不是只有 `Aborted (core dumped)` 一行。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
## Needs-Human

**执行 2026-12-15T07:43:36.809Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4（生产载体，本地可跑）：改动落地后，一次**本地静态相位**运行（`bash scripts/test.sh --static-checks`，非 fixture、非合成日志）的日志里，任何一个失败 case 都带得回子进程 stderr 尾行（`grep -A3 'MUTATION .*not-evaluated' <log>`），而不是只有 `Aborted (core dumped)` 一行；在该轮 Evidence 里贴出命令、日志路径与命中行。CI 上的同一读数作为附注，不阻塞完成。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
