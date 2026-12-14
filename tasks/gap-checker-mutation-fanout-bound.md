---
id: gap-checker-mutation-fanout-bound
title: checker-mutation 用例扇出无界（缺省 nproc=128）⇒ CI 上 node 子进程 Aborted (core
  dumped)，静态门判红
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

**现象（直接量，2026-12-14，`gh run view` 落盘日志）**：develop 的静态检查相位里 `checker-mutation-check` 反复判红，两类逐字证据：

- run 49217579578 `:1099`：
  `checker-mutation-cases/dispatch-record-fingerprint-reason-check.sh: line 36: 20288 Aborted (core dumped) node --no-warnings --experimental-strip-types "${checker_dir}/dispatch-record.ts" --add …`
  ⇒ case 打印 `baseline WRITE failed` → exit 4 → 汇总 `mutations_that_always_red: 1` → `STATIC_CHECK_FAILED: checker-mutation-check exit=1`
- run 49217579578 `:1300`：
  `checker-mutation-cases/direct-to-develop-bypass-check.sh: line 54: 23466 Aborted (core dumped) node … direct-to-develop-bypass-check.ts`
  ⇒ 该 checker 在每次 run 都落到 `STATIC_CHECK_NOT_EVALUATED`

**机制（扇出无界）**：`plugin/scripts/checker-cost-lib.sh:132` 的 `_run_par_max="${STATIC_CHECK_CONCURRENCY:-}"` 缺省取 `nproc`；runner 实测 `nproc=128`（run 49288369795 `:803` 逐字 `nproc=128  node_procs=0  swap=32767MB  [nproc-invariant ok]`）⇒ 89 个 checker 同时启动。`plugin/scripts/checker-mutation-check.ts:325` 又把 89 个用例按 `CHECKER_MUTATION_PARALLEL ?? STATIC_CHECK_CONCURRENCY ?? nproc` 再扇出一层，每个用例再 spawn 2~6 个 `node --experimental-strip-types` 子进程 ⇒ 一次静态相位在同一个 cgroup 里起数百至上千个 node 进程。

**为什么 `nproc` 不是这一层的界（硬规则 4b：代理量与实际偏离）**：这一层的约束是**进程数/内存**，不是 CPU 核数。`nproc` 在 128 核 runner 上给出 128，而 workflow 已经给测试体钉了 `--test-concurrency=16`（`.github/workflows/ci.yml:434`）——同一台机器、同一个作业，静态门的扇出是它的 8 倍，且没有任何一方记录过这个差值的理由。

**与既有裁定的张力（必须显式处理，⛔ 不得静默推翻）**：`tasks/gap-checker-mutation-parallel-case-loop.md`（done）Plan 第 3 步逐字要求 `⛔ 不写 128 / 16 / 4 这类字面量——scripts/test.sh:453-455 已把这条警告逐字写在旁边`。那条裁定的**对象是「CPU 核数」**；本任务的新证据是**该量不是这一层的约束**（硬规则 4 推论二：读宿主的表达式可以，字面值不行——但 `nproc` 读的是错的宿主量）。⇒ 本任务要给出的是**换一个正确的量**（内存/进程预算），不是把 `nproc` 换成一个更好看的字面量。

<!-- dedup-ref -->
**去重核对（按机制，不按症状关键词）**：`tasks/gap-checker-mutation-parallel-case-loop.md`（done）是本条的**前身**——它把用例循环并行化了，并明确把上限交给 `nproc`；本条是那个决定的到期结算（新证据：崩溃）。`tasks/gap-run-static-checks-zero-concurrency-can-parallelize.md`（done）并行化的是 `run_checker` 的**调用**（层间），本条是 `checker-mutation-check` **内部**的用例扇出与其上限来源。`tasks/gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable.md`（done）修的是套件 scope 的 `OOMPolicy=continue`（OOM 后的归属语义），不涉及扇出上界。三者均不覆盖本条机制。

## Plan

1. **先测边界**（⛔ 不预设数字）：在一次真实静态相位里记录并发峰值（`ps` 采样或 `/proc/<pid>` 计数）与该 cgroup 的 `memory.peak`，写入任务体。取值必须穿过所有中间层还取得到（硬规则 4c）。
2. **换量**：把 `_run_par_max` 的缺省从 `nproc` 改为**内存预算推导**（例如 `memory.max / 单进程 RSS 上界`）；若推导在 runner 上不可得，则在 CI 里显式钉 `STATIC_CHECK_CONCURRENCY`，并在 workflow 注释里写下与 `--test-concurrency=16` **同源**的预算理由（声明式常量 + 记录理由，符合硬规则 4 推论二的可接受形态）。
3. **同源**：`CHECKER_MUTATION_PARALLEL` 与 `STATIC_CHECK_CONCURRENCY` 的推导只保留一处（硬规则 5b：⛔ 不再造第二份）。
4. **可取证**：提供一个只读读数（例如 `--print-concurrency`），使「本机推导出多少、依据哪个量」一条命令可查。

## AC

- [ ] AC1（能取假）：用等价于 `source plugin/scripts/checker-cost-lib.sh` 的入口打印 `_run_par_max`，在 `nproc=128` 的宿主上 **≠ 128**，并同时打印它所依据的那个量及其读数。贴出命令与输出。
- [ ] AC2（负控制）：一个 89 用例的 fixture（每例 `sleep 1`）在池里实测峰值并发 ≤ 上界；把上界改回 `nproc` 时峰值必须变大。贴两个读数。
- [ ] AC3（生产载体）：改动落地 develop 后，下一次 develop CI run 的静态相位日志里 `Aborted (core dumped)` 计数为 **0**（`gh run view <id> --log | grep -cF 'Aborted (core dumped)'`），并贴出该 run id 与静态相位 `duration_ms`。
- [ ] AC4（张力处理）：在任务体写明 `gap-checker-mutation-parallel-case-loop` 那条「不写字面量」裁定被如何处理（换量 vs 声明式常量），并贴出 `scripts/test.sh:453-455` 当前原文，证明没有把警告删掉了事。

## DoD

静态相位的并发上界改为一个**实际约束该资源**的量；89 个用例 × 89 个 checker 的扇出不再把 cgroup 打到 OOM；`Aborted (core dumped)` 在 CI 上归零；AC1–AC4 全勾且各自附实测读数。

## Touches

- tasks/gap-checker-mutation-fanout-bound.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-cost-lib.sh
- .github/workflows/ci.yml
- plugin/test/checker-mutation-check.test.mjs