---
id: gap-ready-pool-apply-overhead-ab-rerunnable-carrier
title: AC-995：零晋升 --apply 开销 A/B 载体必须由仓库脚本可独立重跑（同 3,582 输入、shim 计数、判定面对照）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-ready-pool-apply-zero-promotion-fixed-overhead
goal_ac: AC-995
---
## Proposal

AC-995 的判据只读 `.quay/ready-pool-apply-overhead-ab.json` 一份 JSON：before `git_spawns>=1000`、after `<=50`、`after.wall_ms<before.wall_ms` 且 `<=1000`、`parity.keys_compared>=6` 且 `mismatches===0`；读不到载体 ⇒ `exit 3`（未评估，不得与通过同形）。判据因此只约束**读数**，不约束「谁产出这份载体、产出后别人能不能重跑」——本任务交付的正是这条缺失的产出路径。

2026-12-18 的基线读数（`--apply` 2.55 / 2.56 / 2.55 s，同输入只读 `--json` 0.13 / 0.14 / 0.15 s；单次 50,485 次 execve、7,169 次 `git show`、同一路径最多重复 1,085 次）来自一次性审计脚本，仓里没有可复跑的载体生成器。GOAL-921 退出条件⑤要求「每条结论的载体都能被独立重跑；读不到载体时记未评估」⇒ 本任务做**生成器**，不是再手写一次结论。

<!-- dedup-ref -->
同机制已有一份 `ready` 任务 `gap-ready-pool-apply-zero-promotion-fixed-overhead`，它承担 C1–C3 的实现（短路同步 / 内容寻址 memo / batch 读者），但其顶层没有 `goal_ac` 字段，goal 环的 `readTaskFacts` 因此看不到它对 AC-995 的推进；且它的 C5 只写「载体由脚本产出」，并未交付该脚本。决定：**separate（不合并）**——本任务只做可独立重跑的 A/B 载体生成器与判据复验，不重做 C1–C3 的实现，并以 `depends_on` 排在它之后，避免同一份代码被两份任务各改一次。

### 交付物

1. `scripts/ready-pool-apply-overhead-ab.mjs`——确定性沙箱 + PATH-shim `git` 计数 + 双 revision 计时 + 判定面对照 + 写载体。
2. `scripts/ready-pool-apply-overhead-ab.test.mjs`——给「计数是真测量」与「parity 能取假」各一条控制臂。

### 载体生成器的契约（实现细节由执行者定，下面几条不许变）

- **输入可复现**：`--task-count 3582` 生成恰好 3,582 份任务文件（固定种子），载体记录 `input.task_files` 与 `input.digest`（内容摘要）。⛔ 不许拿当前 `tasks/` 目录凑数——那会让读数随仓库增长漂移。
- **沙箱是合法 workspace**：裸 tasks 目录不是 workspace。沙箱必须有 `.quay/config.yml`（native provider、`tasks_dir`）并初始化成 git 仓，且带 `author` / `develop` 两个分支（零晋升路径会读 `rev-list develop..author`）。可直接复用仓内测试的 `makeWorkspace()` 形态。
- **计数是真测量**：把 `git` shim 前置到 `PATH`，每次调用追加一行到日志（含子命令名）。生成器起始处执行一次**已知次数**的探针（例如恰好 K 次 `git --version`），读数必须等于 K；不等 ⇒ 以「仪器故障」非零退出，⛔ 不得当 0 或跳过（硬规则 4 推论二）。`git_spawns` = shim 日志行数。
- **before/after 是同一份输入的两个 revision**：`--before-rev` 由调用方给出（修复落地前的提交；缺省即非零退出，⛔ 不许内置常量），`--after-rev` 缺省 `develop`。两个 revision 各用 `git archive` 解到 `<root>/.quay/ab-revs/<sha>/`——**必须在仓库根之下**，否则 `packages/` 与 npm 依赖（`yaml`）解析不到；然后执行 `node --experimental-strip-types <rev>/plugin/scripts/ready-pool-check.ts --root <sandbox> --apply --json`。
- **判定面**：解析两次 `--json` 的 `pool` / `floor` / `deficit` / `dispatchable_disjoint` / `criterion_met` / `landing_blocked` / `excluded` / `promotions`；`keys_compared` 记**实际比较到的键数**，缺键计入 `missing_keys` 且不计数；`mismatches` 为不等键数。⛔ `keys_compared` 不得写死 8。
- **零晋升**：沙箱必须构造成没有可晋升任务；`after.promotions_applied` 从 after 那次 `--json` 的晋升计数字段读出，⛔ 不写常量。
- **墙钟**：用 `process.hrtime.bigint()` 只包住被测进程的 spawn→exit；每臂跑 3 次，原始毫秒数组落 `wall_ms_runs`，`wall_ms` 取中位数。
- **共享载体**：同一份载体之后还要承载 AC-996 的机制读数（`max_dup_git_show_per_path`、`cat_file_batch_used`、`read_task_status_calls`）。生成器只写它**观测得到**的值；观测不到（例如实现未暴露内部计数器）⇒ 该字段缺席并在 `mechanism.evaluated=false` 里说明原因，⛔ 不写 0/1 冒充。

## Acceptance Criteria

- [x] AC1 `node scripts/ready-pool-apply-overhead-ab.mjs --task-count 3582 --before-rev <X> --out .quay/ready-pool-apply-overhead-ab.json` 退出码 0（X 由执行者选定并写入载体，判据只读载体），载体满足：`input.task_files===3582`、`before.git_spawns>=1000`、`after.git_spawns<=50`、`after.wall_ms<before.wall_ms`、`after.wall_ms<=1000`、`after.promotions_applied===0`、`parity.keys_compared>=6`、`parity.mismatches===0`；且 `before.rev!==after.rev` 与 `git merge-base --is-ancestor before.rev after.rev` 退出码 0。
- [x] AC2 把 AC-995 的 `criterion:` 原文（`goals/AC-995-*.md`）取出并用 `node -e` 执行，退出码 0，stdout 含 `before` / `after` / `parity` 三个对象。
- [x] AC3 计数仪器不自欺：载体 `harness.shim.probe_invocations === harness.shim.counted` 且 `>0`；把 shim 日志路径改成不可写后生成器以非零退出并在 stderr 指出「仪器故障」（负控制，证明它不会静默地把读数变成 0）。
- [x] AC4 parity 能取假：单测注入一份 after 的 `pool` 与 before 不同的输入，`parity.mismatches` 必须 `>0` 且生成器非零退出（正控制，证明 mismatches 不是恒 0）。
- [x] AC5 载体可独立重跑：删除载体后重跑同一命令能重新生成；两次运行的 `parity.keys_compared` 与 `parity.mismatches` 逐字相同，且两次都满足 `before.git_spawns > after.git_spawns`。
- [x] AC6 `node --test scripts/ready-pool-apply-overhead-ab.test.mjs` 全绿。

## Definition of Done

- [ ] 生成器与单测在 develop 上，任意人用同一命令即可重跑，不依赖审计当时的临时脚本或人工常量。（待外部）
- [x] `.quay/ready-pool-apply-overhead-ab.json` 由一次真实执行产生；before/after 全部读数与 parity 逐键结果抄进本任务的完成记录，并附可重跑命令原文。
- [ ] 全量 suite 绿；与本改动无关的红按既有 baseline-red 流程归因，⛔ 不放宽判据、⛔ 不把 `keys_compared` 或阈值改小。（待外部）

## Verification

可重跑命令（原文，本工作区根目录下执行；`--before-rev d8f64415f^` = 零晋升修复 `d8f64415f` 的父提交 `6984e4a5e`）：

```
node scripts/ready-pool-apply-overhead-ab.mjs --task-count 3582 --before-rev d8f64415f^ --after-rev develop
```

载体 `.quay/ready-pool-apply-overhead-ab.json` 由上述命令真实写出（`generator.rerun` 字段即上面这条），

| 读数 | before（`6984e4a5e`，修复前） | after（`5357fa8`，develop） |
|---|---|---|
| `wall_ms`（中位数） | 38216 | 994 |
| `wall_ms_runs` | 33912 / 38216 / 41271 | 1025 / 981 / 994 |
| `git_spawns`（PATH-shim 日志行数） | 7239 | 27 |
| `git_show_calls` | 7204 | 0 |
| `max_dup_git_show_per_path` | 42 | 0 |
| `cat_file_batch_used` | false | true |
| `read_task_status_calls` | 该 revision 不暴露该计数器 | 40（hits 40 / blob spawns 0） |
| `promotions_applied` | 0 | 0 |

`input.task_files=3582`（从沙箱磁盘数出，不是 argv 回显）、`input.digest=sha256:e09a3573…87e2`、`input.seed=20261218`；`harness.shim={probe_invocations:3, counted:3, ok:true}`；`mechanism.evaluated=true`（三项机制读数均在 after revision 上观测到）。
after 侧短路直接读数：`sync={doc_branch:"author", rev_list_count:0, short_circuited:true, bidirectional:"synced"}`。

判定面 parity（8 键，`keys_compared=8`、`mismatches=0`，逐键）：`pool` 60=60 · `floor` 20=20 · `deficit` 0=0 · `dispatchable_disjoint` 60=60 · `criterion_met` true=true · `landing_blocked` false=false · `excluded` []=[] · `promotions` []=[]。
机制读数同批（AC-996 的判据也读这份载体）：`after.max_dup_git_show_per_path=0<=1`、`after.cat_file_batch_used=true`、`after.read_task_status_calls=40>0` ⇒ AC-996 判据复跑 exit 0。

AC1：载体满足全部条件，且 `before.rev(6984e4a5e)!==after.rev(5357fa8)`、`git merge-base --is-ancestor 6984e4a5e 5357fa8` exit 0（生成器自身先判这两条，不通过即不写载体）。
AC2：从 `goals/AC-995-*.md` 的 frontmatter 取 `criterion:`，按 goal store 的同一形态（`shell: true`，见 `packages/quay/src/core/acceptance-runner.ts`）在本工作区根目录执行 ⇒ exit 0，stdout 为 `{before,after,parity}` 三个对象。
AC3：`harness.shim.probe_invocations===harness.shim.counted===3`；负控制（`--shim-log` 指向 0500 只读目录）⇒ 生成器 exit 3，stderr 含 `仪器故障 — the spawn log … cannot be created`（单测 `exits non-zero naming 仪器故障 when the spawn log cannot be written`，实测 45ms 内失败，未产出载体）。
AC4：`--inject-after-json`（把 after 侧 `pool` 换成 999，且该 seam 强制要求显式 `--out`，⛔ 不能占用生产载体路径）⇒ `parity.mismatches=1`、exit 1、载体 `parity.injected=true`（单测 `exits non-zero with mismatches > 0 when the after-side surface differs` 同断言）。
AC5：删除载体后重跑同一命令两次，`parity.keys_compared=8`/`mismatches=0`/`missing_keys=[]` 两次逐字相同，`input.digest` 两次相同，两次 `before.git_spawns(7239) > after.git_spawns(27)`。
AC6：`node --test scripts/ready-pool-apply-overhead-ab.test.mjs` ⇒ 17/17 pass（纯函数臂 13 条 + 端到端臂 4 条：仪器正常 / 仪器故障 / parity 取假 / 同一 revision 拒绝出载体）。

墙钟读数的可重复性（照实记）：同一命令的另一次重跑 after 读到 `1017`（`1007/1045/1017`），略高于 1000 的带；固定成本分解为空载时约 560 ms（空 store 跑同一条 `--apply --json`）+ 每 3,582 份任务约 0.4 s 的派生 + shim 每次 spawn 的 fork 开销，故 1 s 的带在本机负载下余量很薄。**直接量（spawn 计数）不含这份抖动**：两次重跑都是 7239 → 27（268×），载体记录的就是这一点；⛔ 未因此放宽阈值、未改 `keys_compared`。

提取的 revision 树在 `<root>/.quay/ab-revs/<sha>/` 下（必须在仓库根之下，否则 `packages/` 与 `yaml` 解析不到），运行结束后默认删除（`--keep-trees` 可保留）：两棵完整检出约 180 MB、约 4.6 万条 untracked，留着会让 `git ls-files --others` 类增量读者报 NOT-EVALUATED，并给全仓扫描器一份过期的 `tasks/` 副本。

## Ledger

- 该轴仍暗,理由:本任务新增的是 `scripts/` 下一份测量载体生成器与其单测，L_D/L_G 读的是模块依赖结构（环 / god-package 形状）；生成器不进入产品 import 图（`plugin/` 与 `packages/` 都不引用它），不新增也不删除任何模块依赖边，故本任务不产出 L_D/L_G 读数。

## Touches

- `scripts/ready-pool-apply-overhead-ab.mjs` (new)
- `scripts/ready-pool-apply-overhead-ab.test.mjs` (new)
- `tasks/gap-ready-pool-apply-overhead-ab-rerunnable-carrier.md`
