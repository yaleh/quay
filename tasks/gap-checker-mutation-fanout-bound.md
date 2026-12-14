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

## Measurements（Plan 第 1 步，2026-12-14 本机）

本机 `nproc=128`；本进程 cgroup = `/user.slice/user-1004.slice/…/quay-anchor-quay-…scope`。采样 = 每 200 ms 用 `ps` 对「cmdline 含本 worktree 路径的 node 进程」计数/求和（可归属到本相位；⛔ 不是整机 node 数）。

- **上界声明为 8**（`STATIC_CHECK_CONCURRENCY=8 bash scripts/test.sh --static-checks`，exit 0）：
  `peak_node_procs=17`（8 槽 ⇒ ≈2.1 进程/槽，内层用例池是放大器）、`peak_sum_node_rss=2,274,772 KiB`（≈278 MiB/槽）、`peak_single_node_rss=681,628 KiB`。
- **用本任务的新推导缺省值**（无 env）跑同一完整静态相位（exit 0，0 个 `STATIC_CHECK_FAILED`）：
  `peak_node_procs=55`、`peak_sum_node_rss=4,378,164 KiB`、`peak_single_node_rss=677,192 KiB`。
- **`memory.peak`**（本进程 cgroup）：8,907,206,656 → 8,979,304,448（一轮）／9,426,759,680 → 9,426,759,680（末轮）。⚠️ 该 cgroup 与同机其它会话共享 ⇒ `memory.peak` 不是本相位可归属的直接量（硬规则 4b）；可归属的直接量是上面的「本 worktree 进程树的 node RSS 之和」。
- ⛔ **未在本机跑「无上界（128）」的真实静态相位**：那正是本条要修的崩溃形态（CI run 49217579578 就是它的代价读数），在共享宿主上重放会把风险转给同租户。AC2 的负控制用 `sleep 1` fixture 量池的扇出，不消耗 node 内存。

**AC1 命令与输出**（`basis=cgroup-envelope`：打印它除的那个量及读数）：

```
$ echo "nproc=$(nproc)"; bash plugin/scripts/checker-cost-lib.sh --print-concurrency
nproc=128
_run_par_max=45
basis=cgroup-envelope
pids.max=303379
pids.current=169
memory.max=27917287424
memory.current=3626479616
procs_per_slot=3
bytes_per_slot=536870912
proc_cap=101070
mem_cap=45
rc=0
```

（推导随 cgroup 的实时用量变化：同一命令在另一时刻读到 `_run_par_max=41/42`，`basis` 与读数不变。）

**AC2 两个读数**（真池 + 89 个 `sleep 1` fixture，`plugin/scripts/checker-mutation-check.ts` 的 `runCases`）：

```
$ DERIVED=$(bash plugin/scripts/checker-cost-lib.sh --print-concurrency --value)   # 45
$ node --no-warnings --experimental-strip-types /tmp/measure-pool.mjs "$DERIVED"
derived=45 nproc=128
cap=45  label=derived peak=45 wall_ms=2231 executed=89 errors=0 pass=89
cap=128 label=nproc   peak=89 wall_ms=1361 executed=89 errors=0 pass=89
```

同一断言已钉进 `plugin/test/checker-mutation-check.test.mjs`（`fanout-bound AC2`，14/14 pass；另有 `fanout-bound AC1` 与「case pool reads the SAME cap」两条）。

## AC

- [x] AC1（能取假）：`bash plugin/scripts/checker-cost-lib.sh --print-concurrency` 在 `nproc=128` 的宿主上打印 `_run_par_max=45`（≠128），并同屏打印 `basis=cgroup-envelope` 与它所依据的 `pids.max` / `memory.max` / `memory.current` / `mem_cap` 读数（见「Measurements」）。
- [x] AC2（负控制）：89 用例（每例 `sleep 1`）在真池里实测峰值并发：cap=45 → peak=45；把上界改回 `nproc=128` → peak=89（变大）。两个读数见「Measurements」，并已钉为 `plugin/test/checker-mutation-check.test.mjs` 的 fanout-bound AC2。
- [ ] AC3（生产载体）：改动落地 develop 后，下一次 develop CI run 的静态相位日志里 `Aborted (core dumped)` 计数为 0（`gh run view <id> --log | grep -cF 'Aborted (core dumped)'` = 0），并贴出该 run id 与静态相位 `duration_ms`（待外部）。
- [x] AC4（张力处理）：处理方式与 `scripts/test.sh:563-565` 当前原文见下节；`scripts/test.sh` 不在本任务 Touches 内，本轮未改动它，警告没有被删。

## AC4 — 前身「不写字面量」裁定的张力处理

前身 `tasks/gap-checker-mutation-parallel-case-loop.md`（done）的 `⛔ 不写 128 / 16 / 4 这类字面量`，**对象是 CPU 核数**。本条的直接证据（`fork: retry: Resource temporarily unavailable` → node `Aborted (core dumped)`）说明本层的量是**进程数/内存**。处理 = **换量**（不是换一个更好看的字面量），三个落点：

- **缺省（`checker-cost-lib.sh`）**：删除 `nproc` 回退。推导 = `pids.max` / `memory.max` 减去已用量，除以**实测**的每槽包络（`STATIC_CHECK_PROCS_PER_SLOT=3`、`STATIC_CHECK_BYTES_PER_SLOT=512 MiB`；实测 17 进程/8 槽、278 MiB/槽、单进程峰值 666 MiB），两者取小；cgroup 无可读包络时退回 `MemTotal`；再读不到 ⇒ `NOT-EVALUATED` + 顺序执行并在 stderr 报出（⛔ 不回退 `nproc`）。**默认路径不新增并发数值字面量**；两个物理包络常量不是并发值。
- **CI**：显式钉 `STATIC_CHECK_CONCURRENCY: "16"`，声明式常量 + 使用点记录理由（16 主 + 4 serial + 4 lowconc = 24 = `docs/operations/host-budget.md` 给本 job 的份额；与 `--test-concurrency=16` 同源，硬规则 4 推论二允许的形态）。
- **同源**：`CHECKER_MUTATION_PARALLEL` / `STATIC_CHECK_CONCURRENCY` 的推导只有一处（lib 的 `static_check_concurrency_basis`）。bash 池把解析值 `export STATIC_CHECK_CONCURRENCY`，`checker-mutation-check.ts` 的 `resolvePoolMax` 继承同一值；被独立调用时它也调 `lib --print-concurrency --value`，不另写推导（测试 `fanout-bound: the case pool reads the SAME cap as the bash pool` 钉住）。

`scripts/test.sh:563-565` 当前原文（逐字，列表项内缩进）：

```
  # Concurrency bound: run_checker's own STATIC_CHECK_CONCURRENCY (default `nproc`) — the SAME
  # host-derived expression the full path uses. ⛔ No literal here: a number that happens to equal
  # this box's core count becomes a real limit on a bigger box, silently (hard rule 4 推论二).
```

⚠️ 已知遗留（写明，不静默）：该注释括注的 `(default `nproc`)` 描述的是**改前**行为，现已过期；`scripts/test.sh` 是本任务 Touches 之外的 hub 文件（改它会迫使 fan-in 跑全量 suite），故本轮未动，留待一处后续改动把该括注改为「默认 = `checker-cost-lib.sh` 的 `--print-concurrency` 推导」。

## ADR-007 dark-axis record

- L_D import-graph: valueSccs=0 typeSccs=0 files=687 edges=2083

（读数：`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`evaluated:true`，`verdict.ok:true`。本机无 archguard CLI / `.archguard` manifest，故本轮未取 L_G 读数；本改动不动模块边界。）

## DoD

静态相位的并发上界改为一个**实际约束该资源**的量；89 个用例 × 89 个 checker 的扇出不再把 cgroup 打到 OOM；`Aborted (core dumped)` 在 CI 上归零；AC1–AC4 全勾且各自附实测读数。

## Touches

- tasks/gap-checker-mutation-fanout-bound.md
- plugin/scripts/checker-mutation-check.ts
- plugin/scripts/checker-cost-lib.sh
- .github/workflows/ci.yml
- plugin/test/checker-mutation-check.test.mjs

## Blocker

**2026-12-14T14:45:43.678Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-checker-mutation-fanout-bound.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 87b1fe7c30ce5a1b09658275da2da5214fac4016 observed 222a82a3ce8abdf80eca267a6e9169bffb66095e. The pre-landing checks verified 721d2e6076526f6871dca70356c8a566f861e505 on base 87b1fe7c30ce5a1b09658275da2da5214fac4016; develop is now 222a82a3ce8abdf80eca267a6e9169bffb66095e. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 721d2e6076526f6871dca70356c8a566f861e505 was verified on base 87b1fe7c30ce5a1b09658275da2da5214fac4016; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：7b367bdd-1595-4375-b5dc-127498274bdd
