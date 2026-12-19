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

- [ ] AC1 `node scripts/ready-pool-apply-overhead-ab.mjs --task-count 3582 --before-rev <X> --out .quay/ready-pool-apply-overhead-ab.json` 退出码 0（X 由执行者选定并写入载体，判据只读载体），载体满足：`input.task_files===3582`、`before.git_spawns>=1000`、`after.git_spawns<=50`、`after.wall_ms<before.wall_ms`、`after.wall_ms<=1000`、`after.promotions_applied===0`、`parity.keys_compared>=6`、`parity.mismatches===0`；且 `before.rev!==after.rev` 与 `git merge-base --is-ancestor before.rev after.rev` 退出码 0。
- [ ] AC2 把 AC-995 的 `criterion:` 原文（`goals/AC-995-*.md`）取出并用 `node -e` 执行，退出码 0，stdout 含 `before` / `after` / `parity` 三个对象。
- [ ] AC3 计数仪器不自欺：载体 `harness.shim.probe_invocations === harness.shim.counted` 且 `>0`；把 shim 日志路径改成不可写后生成器以非零退出并在 stderr 指出「仪器故障」（负控制，证明它不会静默地把读数变成 0）。
- [ ] AC4 parity 能取假：单测注入一份 after 的 `pool` 与 before 不同的输入，`parity.mismatches` 必须 `>0` 且生成器非零退出（正控制，证明 mismatches 不是恒 0）。
- [ ] AC5 载体可独立重跑：删除载体后重跑同一命令能重新生成；两次运行的 `parity.keys_compared` 与 `parity.mismatches` 逐字相同，且两次都满足 `before.git_spawns > after.git_spawns`。
- [ ] AC6 `node --test scripts/ready-pool-apply-overhead-ab.test.mjs` 全绿。

## Definition of Done

- [ ] 生成器与单测在 develop 上，任意人用同一命令即可重跑，不依赖审计当时的临时脚本或人工常量。
- [ ] `.quay/ready-pool-apply-overhead-ab.json` 由一次真实执行产生；before/after 全部读数与 parity 逐键结果抄进本任务的完成记录，并附可重跑命令原文。
- [ ] 全量 suite 绿；与本改动无关的红按既有 baseline-red 流程归因，⛔ 不放宽判据、⛔ 不把 `keys_compared` 或阈值改小。

## Touches

- `scripts/ready-pool-apply-overhead-ab.mjs` (new)
- `scripts/ready-pool-apply-overhead-ab.test.mjs` (new)
- `tasks/gap-ready-pool-apply-overhead-ab-rerunnable-carrier.md`
