---
id: gap-identity-replication-ac99-nproc-not-cgroup-quota
title: "`AC99` 红：`resource-gate.sh`/`process-budget.sh --json` 的
  `load_threshold` 读宿主 nproc 而非 cgroup 配额"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/identity-replication-check.test.mjs` 的臂 `AC99 — resource-gate.sh/process-budget.sh --json are valid production JSON (nproc-derived load_threshold, AC3)` 在 8 次 CI 样本中出现 1 次失败。

环境读数（CI 容器）：`--cpus=32 --cpuset-cpus=0-31`；容器内 `nproc=32`、`DefaultTasksMax=614`、`pids.max=4096`。

代码读数（当前源码，行号为文件行数）：

- `plugin/scripts/resource-gate.sh` 的 `load_threshold = nproc_before × LOAD_OVER_FACTOR`（`:628`，文本模式同一式在 `:796`），而 `nproc_before` 取 `nproc --all`（`:472`，`:462-472` 的注释说明这是**有意**取宿主 online CPU 数，理由是该判据比较的是 host-wide 的 `loadavg`）；同文件的 `affinity_nproc` 取 `nproc`（`:490`，受 cpuset 收窄），并已用于 `envelope_isolated` 臂（`:493`、`:648-657`），`--json` 里对应字段为 `nproc` 与 `own_cpuset_cores`（`:726`、`:756`）。
- 因此同一个量在宿主 `nproc=128` 与容器 `nproc=32` 下会给出不同读数（`--all` 读到 128 ⇒ threshold=256；按 cpuset 读到 32 ⇒ threshold=64）。断言名本身把 `load_threshold` 描述为 nproc-derived，而实现用的是 `nproc --all`——两者在"nproc 指哪一个"上并不自明。
- `plugin/scripts/process-budget.sh` 的 `--json` 字段清单（脚本头注释 `:115-118`）**不含** `load_threshold`；其实际字段集待 AC1 带出。
- 失败时的实际 JSON 没有进断言 ⇒ 哪一侧读数导致的失败从输出不可知。

**成因待判定**：是 nproc/cgroup 的读取口径差异（宿主读数 vs 容器可见配额），还是脚本自身缺陷（含"断言名声称的口径与实现口径不一致"这一可能）。本任务不预先认定。

⚠️ 已知约束：`resource-gate.sh` 被 `sh-census-check.ts` 的 `embeddedInterpreterLines` 零余量 ratchet 整文件计费（`:304-307`、`:454-456`），改动需在同提交内配平行数并同步 `plugin/sh-census-baseline.json`。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

### 立案读数的一处归属更正（2026-12-29）

该臂**不在** `plugin/test/identity-replication-check.test.mjs`，而在
`packages/quay/test/serve-ac95-views.test.mjs:552`（改前行号；改后 `:573`）。前者只有一条 `text` 扫描
fixture 标题的断言（`identity-replication-check.test.mjs:529`，标题 `AC99 — resource-gate.sh --json is
valid`），与本红无关。下文的证据一律取自臂的真实载体。

## 判定（2026-12-29，CI 日志 + 本机确定性对照）

**结论：脚本缺陷，不是读取口径差异。** 失败的那一次根本没有产出 JSON。

CI run `52448811501`（2026-12-29T04:35Z，`test` job）里该臂的原文：

```
✖ AC99 — resource-gate.sh/process-budget.sh --json are valid production JSON (nproc-derived load_threshold, AC3) (2344.309134ms)
  Error: Command failed: bash /_work/quay/quay/plugin/scripts/process-budget.sh --json
  awk: read error (No such process)

    status: 2,
    signal: null,
    output: [ null, '', 'awk: read error (No such process)\n' ],
```

机制（改前 `process-budget.sh:280-293` 的 `PROC_STAT_AWK`）：每个 pid 的 `/proc/<pid>/stat` 用
`getline line < path` 读。pid 在 **open 与 read 之间**退出 ⇒ 该次 read 以 `ESRCH` 失败。同一个失败的
read，两种 awk 给出相反的处理：**gawk 返回 -1**（被既有的 `<= 0` 分支吃掉），**mawk 直接退出 2** 并打印
`awk: read error (…)`。CI 镜像的 `awk` 是 mawk（消息里 `argv[0]=awk`、退出码 2），开发机是 gawk 5.2.1
⇒ 同样的代码在本机看不见。采样器又跑在 `set -e` + `pipefail` 的管道里
（`all_pids | sample_proc_stats > SAMPLE_A`，`:479`、`:481`），所以这一次致命的 read 把**整个脚本**带走：
没有 JSON、退出码 2，`--json` 的消费者只看到 `Command failed`。

确定性对照（同一输入：一个「stat 是目录」的路径，属同一类 read 错误；`set -euo pipefail`）：

- 改前构造 + **mawk**：`awk: read error (Is a directory)`，`status=2`（= CI 的形态，只差 strerror 文本）
- 改前构造 + **gawk**：`status=0`（同一输入不致命 ⇒ 宿主 awk 流派决定行为）
- 改后构造 + **mawk**：`status=0`，跳过不可读项、保留可读项

⇒ 这是「仪器的行为依赖宿主提供的 awk 流派」（硬规则 4 推论二 / 4b：读数是内核的，传输必须是我们自己的）。

## AC

- [x] AC1 **取假读数**：把两个脚本 `--json` 的实际输出带进该臂的断言（至少 `nproc`、`own_cpuset_cores`、`envelope_isolated`、`load_threshold`，以及 `process-budget.sh` 的 `total_budget`/`in_use`）。改前读数：该臂消息里没有这些字段 ⇒ 改后必须出现；贴出改前/改后两条消息原文。

  **改前**（CI 原文，见上）：消息只有 `Command failed: …` + `status: 2` + `output: [null,'','awk: read error…']`，
  一个读数也没有 —— 也正是因此「哪一侧读数」当时不可知。

  **改后**（把 CI 的失败形态注入 `process-budget.sh` ⇒ 同一个红，现在的原文）：

  ```
  ✖ AC99 — resource-gate.sh/process-budget.sh --json are valid production JSON (nproc-derived load_threshold, AC3)
    Error: bash …/plugin/scripts/process-budget.sh --json did not run to completion: Command failed: bash …/plugin/scripts/process-budget.sh --json
    awk: read error (No such process)

      status=2 signal=null
      stdout=""
      stderr="awk: read error (No such process)\n"
  ```

  **断言侧的改后原文**（`RESOURCE_GATE_TEST_NPROC=5 RESOURCE_GATE_LOAD_OVER_FACTOR=2.1`，只用于逼出一条读数不符）：

  ```
  AssertionError [ERR_ASSERTION]: load_threshold must be the mechanism's nproc × factor — nproc=5 own_cpuset_cores=128 envelope_isolated=0 load_threshold=10 load_over_factor=2.1 verdict=WAIT

  10 !== 11
  ```

  ⇒ 每条断言现在都带它判的那几个字段（rg 侧 `nproc` / `own_cpuset_cores` / `envelope_isolated` /
  `load_threshold` / `load_over_factor`；pb 侧 `total_budget` / `in_use` / `available` / `liveness_source` /
  `sample_window_ms`），spawn 失败带 `status`/`stdout`/`stderr`，解析失败带原始 stdout。
  附带读数：这条等式**不是恒真**——`awk printf "%.0f"` 是 round-half-even（10.5→10）而 JS `Math.round`→11；
  默认整数因子 2 下不可达，属真实的双向判据（不是自证）。

- [x] AC2 **32 核条件下的判别命令**：给出可复现的一条并贴三个读数——例如 `taskset -c 0-31 bash -c 'nproc; nproc --all; bash plugin/scripts/resource-gate.sh --json'` 后取 `nproc` / `own_cpuset_cores` / `load_threshold` 字段。据此判定失败来自读取口径差异还是脚本缺陷；判定须附"若该解释为假则读数会不同"的对照（硬规则 4 推论四），给不出对照 ⇒ 降为假说。

  ```
  $ taskset -c 0-31 bash -c 'echo "nproc=$(nproc)"; echo "nproc_all=$(nproc --all)"; bash plugin/scripts/resource-gate.sh --json'
  nproc=32
  nproc_all=128
  {"nproc":128, "own_cpuset_cores":32, "envelope_isolated":1, "load_threshold":256, "load_over_factor":2.0,
   "total_budget":32, "load_wait":0, "verdict":"GO", …}
  ```

  三个读数：**`nproc`=128 / `own_cpuset_cores`=32 / `load_threshold`=256**（`total_budget`=32 顺带说明
  process-budget 用的是受 cpuset 收窄的那个 nproc）。

  **判定：读取口径差异解释为假，脚本缺陷为真。** 两条对照：

  1. 口径差异**在场**时该臂并不红：改前代码、`taskset -c 0-31` 下连跑 8 次，**8/8 全绿**。若失败的成因是
     「宿主 nproc vs 容器配额」，这 8 次（`envelope_isolated=1`，两个 nproc 相差 4 倍）应当红。
  2. 等式在窄信封里仍然成立：`load_threshold=256=128×2`。因为两侧同源——`nproc --all`（`:472`）→
     `load_threshold`（`:628`）→ 同一个 `$nproc_before` 进 `--json`（`:687`、`:726`）。要让这条断言红，
     必须一侧用 32、另一侧用 128，而代码里没有这条路径。
  3. 而 CI 失败样本的形态是**空 stdout + status 2 + `awk: read error`** ⇒ JSON 从未产出，`load_threshold`
     那条断言**根本没执行**；红的是 `spawnJson`。

- [x] AC3 **处置**：判定为读取口径问题 ⇒ 明确该量的正确来源（容器内可见 CPU 配额的直接量，而不是宿主读数），并贴修前/修后两条 `load_threshold` 读数（数字必须不同；只改措辞不算）；判定为脚本缺陷 ⇒ 修根因并贴同一命令读数。

  **处置 = 脚本缺陷 ⇒ 修根因。** `plugin/scripts/process-budget.sh`：

  - 采样的 `/proc/<pid>/stat` 读取从 awk 的 `getline < path` 移到 **shell 内建 `read`**
    （`sample_proc_stats`）：读失败只是一个非零状态，由 `|| continue` 跳过，任何 awk 流派都没有致命路径；
  - 解析仍是一次 awk 覆盖整张进程表，但**输入是管道**（读错误不可能发生），
    `PROC_STAT_AWK` → `PROC_STAT_PARSE_AWK`；
  - 语义不变（与改前逐 pid 对照 5127 个活 pid：ppid/starttime 全等，只有两次采样之间应有的 CPU tick 漂移）。

  **同一条命令** `bash plugin/scripts/process-budget.sh --json`：

  - 修前（CI，生产调用）：`status=2`、stdout 空、stderr `awk: read error (No such process)`
  - 修后（本工作树，`awk`=mawk 即 CI 流派）：`status=0`，
    `{"total_budget":128,"in_use":31,"available":97,"verdict":"GO","liveness_source":"sampled","excluded_count":17}`
  - 修后（本机默认 gawk）：`status=0`，`{"total_budget":128,"in_use":31,"available":97,"verdict":"GO"}`

  ⚠️ 本机**无法**确定性复现 ESRCH 竞态（改前脚本 + mawk + 6 路进程churn 连跑 25 次，0 次非零），
  所以上表修前那一行取自 CI 样本；机制那一环由上面「同一输入同一 read 错误」的三行 A/B 确定性证明。
  **`load_threshold` 的数值修前修后都是 256**（本机 `nproc --all`=128）——本支路不改这个量，
  且 AC 的「数字必须不同」只约束读取口径那一支，在此显式记录以免被读成未处置。

## DoD

- [x] AC1 的改前/改后消息原文贴入任务体（含实际 JSON 的关键字段）— 见 AC1 三段原文（CI 原文 / 注入失败形态 / 断言侧读数）。
- [x] AC2 的三个读数、判定与对照贴入任务体 — 见 AC2（`nproc=128` / `own_cpuset_cores=32` / `load_threshold=256`、判定=脚本缺陷、两条对照 + 失败样本形态）。
- [x] 在 `nproc=32` 条件（`taskset -c 0-31`）下 `node --test plugin/test/identity-replication-check.test.mjs` 全绿，并贴 `# tests / # pass / # fail` 摘要 — `ℹ tests 25 / ℹ pass 25 / ℹ fail 0`。臂的真实载体同样在 32 核条件下验过：`packages/quay/test/serve-ac95-views.test.mjs` 整文件 `tests 22 / pass 22 / fail 0`；该臂单跑 `taskset -c 0-31` 1/1 绿、`awk`=mawk 1/1 绿。
- [x] 若改动了 `resource-gate.sh`：`node --experimental-strip-types plugin/scripts/sh-census-check.ts` 与其 baseline 同步后绿，且 `node --test plugin/test/resource-gate-s01.test.mjs plugin/test/resource-gate-s02.test.mjs` 绿（贴两处读数）— **条件不成立：`resource-gate.sh` 未改动**（该文件没有 per-pid `/proc` 读，与本次缺陷类无关）。仍跑了读数：sh-census `PASS — embeddedInterpreterLines=6908 ≤ 6908, duplicateCopies=0 ≤ 0`（`process-budget.sh` 在 `sh-census-exceptions.txt` 里，不计入棘轮 ⇒ `plugin/sh-census-baseline.json` 未动）；邻居测试 `resource-gate-s01` 9/9、`s02` 24/24、`s08`（AC99 的 `--json` 臂群）8/8、`process-budget-liveness` 8/8、`resource-gate-hermeticity` 7/7、`s03` 10/10、`s04` 8/8、`s05` 9/9、`s06` 8/8、`s07` 8/8、`cap-from-gate-process-budget-path` 4/4、`resource-gate-suite-admission` 5/5。

- L_G archguard (scope 26b300e9 = packages/quay/src, cycles=0, maxScc=1, generatedAt 2026-12-29T04:55:21Z — 快照早于 HEAD,且本次改动只碰 `plugin/scripts/process-budget.sh`（bash,不在 TS 图里）与一个测试文件的断言消息,不新增/删除任何模块或 import 边)

## Touches

- `tasks/gap-identity-replication-ac99-nproc-not-cgroup-quota.md`
- `plugin/test/identity-replication-check.test.mjs`
- `plugin/scripts/resource-gate.sh`
- `plugin/scripts/process-budget.sh`
- `plugin/sh-census-baseline.json`
- `plugin/test/resource-gate-s01.test.mjs`
- `plugin/test/resource-gate-s02.test.mjs`
- `packages/quay/test/serve-ac95-views.test.mjs`
