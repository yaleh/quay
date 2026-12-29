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

## AC

- [ ] AC1 **取假读数**：把两个脚本 `--json` 的实际输出带进该臂的断言（至少 `nproc`、`own_cpuset_cores`、`envelope_isolated`、`load_threshold`，以及 `process-budget.sh` 的 `total_budget`/`in_use`）。改前读数：该臂消息里没有这些字段 ⇒ 改后必须出现；贴出改前/改后两条消息原文。
- [ ] AC2 **32 核条件下的判别命令**：给出可复现的一条并贴三个读数——例如 `taskset -c 0-31 bash -c 'nproc; nproc --all; bash plugin/scripts/resource-gate.sh --json'` 后取 `nproc` / `own_cpuset_cores` / `load_threshold` 字段。据此判定失败来自读取口径差异还是脚本缺陷；判定须附"若该解释为假则读数会不同"的对照（硬规则 4 推论四），给不出对照 ⇒ 降为假说。
- [ ] AC3 **处置**：判定为读取口径问题 ⇒ 明确该量的正确来源（容器内可见 CPU 配额的直接量，而不是宿主读数），并贴修前/修后两条 `load_threshold` 读数（数字必须不同；只改措辞不算）；判定为脚本缺陷 ⇒ 修根因并贴同一命令读数。

## DoD

- [ ] AC1 的改前/改后消息原文贴入任务体（含实际 JSON 的关键字段）
- [ ] AC2 的三个读数、判定与对照贴入任务体
- [ ] 在 `nproc=32` 条件（`taskset -c 0-31`）下 `node --test plugin/test/identity-replication-check.test.mjs` 全绿，并贴 `# tests / # pass / # fail` 摘要
- [ ] 若改动了 `resource-gate.sh`：`node --experimental-strip-types plugin/scripts/sh-census-check.ts` 与其 baseline 同步后绿，且 `node --test plugin/test/resource-gate-s01.test.mjs plugin/test/resource-gate-s02.test.mjs` 绿（贴两处读数）

## Touches

- `tasks/gap-identity-replication-ac99-nproc-not-cgroup-quota.md`
- `plugin/test/identity-replication-check.test.mjs`
- `plugin/scripts/resource-gate.sh`
- `plugin/scripts/process-budget.sh`
- `plugin/sh-census-baseline.json`
- `plugin/test/resource-gate-s01.test.mjs`
- `plugin/test/resource-gate-s02.test.mjs`
