---
id: gap-fan-in-critical-path-readings
title: fan-in 慢只有单点 P95：新增只读关键路径聚合（per-step P50/P95 + lock wait/hold join + top 3 成本）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-task-check-self-touch-single-verdict-landing
  - gap-ready-pool-starvation-readings
---
## Proposal

**问题（读数）**：quay fan-in P95 7217.158s，占三分量路径 37.6%；`.quay/worker-outcome.jsonl` 603 条 `fan_in_lock_wait_ms`：p50 14ms、p95 2,484,678ms（41.4min）、max 10,858,829ms（3.0h）；2715 条 `mechanical_fan_in.lockHoldSecs`：p50 356s、p95 1124s、max 5508s；`.quay/fan-in-step-trace.jsonl` step-end：suite p95 686s、suite-recovery p95 602s、suite-recovery-baseline-exempt p95 1086s、scoped-gate p95 101s。

**目标**：新增**只读** `plugin/scripts/fan-in-critical-path.ts` + `plugin/test/fan-in-critical-path.test.mjs`，聚合同一 trace 的 per-step P50/P95/n/fail/not-evaluated，join lock wait/hold，输出 top 3 成本与具名 next action；不改调度。

## Contract

measure fan-in-critical-path = `node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts --root . --json` 输出里的字段 steps 与 locks
band fan-in-critical-path = fixture 已知 step/lock 读数 ⇒ 精确百分位；生产 run 输出 top 3 与 lock wait P50/P95
invariant critical-path-sums = 每个 step 的 n 与 trace 中同 step 记录数相等；percentiles 与排序后的样本逐位一致
invoke `node --test plugin/test/fan-in-critical-path.test.mjs`
control 在 fixture 里删掉一个 step 记录 ⇒ 该 step 的 n 与输出 top 3 同时变化；恢复后复现
resume n/a: 只读聚合，不改 driver 生命周期或轮次续跑状态

## AC

- [x] AC1 fixture：已知 step/lock 读数 ⇒ P50/P95 精确相等；贴输入与输出。
  - 证据（2026-12-13，fixture `./.quay/ac-fcp-fixture` 于本 worktree）。**输入**（`fan-in-step-trace.jsonl` 11 行）：`merge-develop` 五条 step-end，`durationMs` = 10/20/30/40/50；`suite-end` 四条 step-end，`durationMs` = 100/200/300/400，其中 `durationMs:400` 那条 `ok:false`。（`worker-outcome.jsonl` 3 行）：`fan_in_lock_wait_ms` = 100 / 300 / （无字段）；`mechanical_fan_in.lockHoldSecs` = 2 / `null` / 1。**输出**（`node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts --root <fixture> --top 3`，exit 0）：
    ```
    steps: 2 step(s)  measured=1150ms  fail=1  not-evaluated=0  open-runs=0
      suite-end        n=  4 samples=  4 p50=  200ms p95=  400ms max=  400ms fail=1 ne=0
      merge-develop    n=  5 samples=  5 p50=   30ms p95=   50ms max=   50ms fail=0 ne=0
    locks: wait n=2 p50=100ms p95=300ms max=300ms | hold n=2 p50=1000ms p95=2000ms max=2000ms | join both=1 waitOnly=1 holdOnly=1 | dominatedBy=comparable
    #1 suite-end: 1000ms (87.0%)
    #2 merge-develop: 150ms (13.0%)
    ```
    逐位核对（nearest-rank = `sorted[ceil(p·n)−1]`，与 `dist-stats.ts` 唯一实现一致）：`[10,20,30,40,50]` ⇒ p50=idx2=**30**、p95=idx4=**50**；`[100,200,300,400]` ⇒ p50=idx1=**200**、p95=idx3=**400**；wait `[100,300]` ⇒ p50=idx0=**100**、p95=idx1=**300**；hold（秒→毫秒）`[1000,2000]` ⇒ p50=**1000ms**、p95=**2000ms**。⛔ 单位换算被单独钉死：`lockHoldSecs:2` 读作 `2000ms`，不是 `2ms`。
  - **invariant**（Contract `critical-path-sums`）：`n` 计的是 `step-end` 条数 —— `merge-develop` 的 5 与 fixture 里该 step 的 step-end 行数相等、`suite-end` 的 4 同理；测试 `AC1 invariant: …` 用独立重数（`trace.filter(event==="step-end" && step===X).length`）逐 step 断言，并对每个 step 断言 p50/p95 等于排序样本的位取值（不是调用被测函数自查）。`openRuns` 单列（`begins−ends`），有开始没结束的 run ⛔ 不补成 0ms 样本。
  - **control**（Contract `control`，测试 `AC1 control: deleting a step record moves both n and the top-N …`）：fixture A/B/C/D = 3000/2500/2000/1000ms，top-3 为 `[A,B,C]`；删掉 B 的唯一 step-end ⇒ `B.n` 1→0、`B.samples`=0、`B.p95`=`NOT-EVALUATED`、top-3 变为 `[A,C,D]`；恢复该行 ⇒ 整份报告与删除前 `deepEqual`。⇒ 读数在删一条记录时会动，不是恒真。
- [x] AC2 生产 run：top 3 成本 step + lock wait/hold P50/P95；贴读数与具名 next action。
  - 证据（2026-12-13，**生产 root = 主检出 `/data/home/yale/work/quay`（⛔ 不是 fixture）**；`node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts --root /data/home/yale/work/quay`，exit 0）：`step-trace=33686 rec (malformed=0)`、`worker-outcome=4040 rec (malformed=0)`、`steps=40 step(s)`、`measured=837038163ms`、`fail=2039`、`not-evaluated=0`、`open-runs=1`。
  - **top 3 成本 step**：① `suite-end` 525,239,343ms（占 62.7%；n=1602，p95=844,133ms，fail=826）② `scoped-gate` 56,796,182ms（6.8%；n=1660，p95=101,413ms，fail=16）③ `suite-recovery` 54,828,343ms（6.6%；n=162，p95=602,012ms，fail=162）。
  - **lock wait/hold**：wait `n=604 p50=14ms p95=2,484,678ms max=10,858,829ms`（= Proposal 的 603 条 + 本轮新增）；hold `n=2724 p50=356,000ms p95=1,124,000ms max=5,508,000ms`（= Proposal 的 2715 条 + 本轮新增，秒→毫秒）。join：`both=603 waitOnly=1 holdOnly=2121`（两半来自同一条尝试记录，⛔ 不按 `(task,runId)` 跨轮配对）；`dominatedBy=comparable`（wait 均值与 hold 均值在 10× 之内 ⇒ 两半都要处理）。
  - **具名 next action**（脚本逐条输出，非人工补写）：`#1 suite-end` → 先跑 `suite-evidence-report.ts` 取本轮 `__PERFILE__` 最慢文件，把最慢 2-3 个文件移出本任务 scoped 面或换泳道；`suite-recovery` 进 top 说明红后重跑在吃预算，先看 `baseline-red` 分类。`#2 scoped-gate` → 先核 `reason=cache-hit` 占比，未命中时在 worktree 预跑 `scripts/test.sh --for-task <id>` 以命中 worker-premerge 缓存。`#3 suite-recovery` → 同 suite 族（162/162 fail ⇒ 重跑全红，先看 baseline-red 分类）。`locks` → 等待与持有同量级：先按 topCosts 压缩持锁段，再按 `fan-in-queueing-model.ts` 的 ρ 决定并发。
  - 附带读数（同一 run，可供下一个优化点）：`acquire-goal-lock n=58 p50=34ms p95=705,516ms` 与 `acquire-develop-lock n=58 p95=67,266ms` —— 锁排队集中在**goal 锁**而非任务 fan-in 锁；`typecheck p95=1,845ms`、`doc-check p95=41,544ms`、`anti-drift p95=325ms` 都远不在 top3。
- [x] AC3 不可读 ⇒ `evaluated:false` + 具名 reason，⛔ 不补零。
  - 证据（2026-12-13，两臂均 **exit 3**）：**臂①**（两个载体都缺）`--root ./.quay/ac-fcp-empty --json` → `evaluated:false`、`reason:"step-trace-unreadable: missing: ENOENT: … fan-in-step-trace.jsonl | worker-outcome-unreadable: missing: ENOENT: … worker-outcome.jsonl"`、`steps.byStep={}`、`steps.totalMeasuredMs="NOT-EVALUATED"`、`locks.waitMs={n:0,p50/p95/max/totalMs/meanMs:"NOT-EVALUATED"}`、`locks.dominatedBy="not-evaluated"`、`topCosts=[]`（⛔ 不是三条 0ms 的 top3）。**臂②**（trace 可读、`worker-outcome` 缺，即本 worktree 的 `.quay`）→ `evaluated:false`，`steps` 仍报 40 step 的真读数（这一半确实读到了），`locks` 整段 `NOT-EVALUATED` 并点名 `worker-outcome-unreadable`；`steps` 的 `n/fail` 未被锁段的缺失污染。测试另有三臂：present-but-empty（`step-trace-empty`）、有记录但无 `step` 字段（`step-trace-empty`，⛔ 不读成"全部很快"）、`durationMs` 缺失/`null`/字符串（计入 `notEvaluated`，**不进样本、不进 top3**；只有非数值样本的 step 其 `p50/totalMs/shareOfSteps` 全为 `NOT-EVALUATED`，⛔ 不是 0%）。
- [x] AC4 `node --test plugin/test/fan-in-critical-path.test.mjs` exit 0；贴 tests/pass/fail。
  - 证据（2026-12-13，本 worktree）：`node --test plugin/test/fan-in-critical-path.test.mjs` → **exit 0**，`ℹ tests 17 / pass 17 / fail 0 / cancelled 0 / skipped 0`。17 个用例覆盖：AC1 精确百分位（含锁单位换算）、AC1 不变量（独立重数 + 位取百分位）、AC1 删记录控制、AC3 四臂、锁 join 四类分区 + `dominatedBy` 两向、坏行计数不致命、next action 带依据、CLI（`--json` exit 0 / `--top` 边界 / 未知参数 exit 2 / 不可读 root exit 3）、只读自证（跑完两个载体字节不变、`.quay` 目录项不变）、`buildSteps` 纯函数。
- [x] AC5 新脚本在 `plugin/scripts/capability-catalog-declarations.json` 声明齐 6 个字段；`capability-catalog.sh --summary` 无 unclassified。
  - 证据（2026-12-13，本 worktree）：六字段 = `QUESTION`（fan-in 的 P95 落在哪一步、是干活还是排队）、`CADENCE`=按需、`INVALIDATION`（两条载体的字段口径：step-end 的 `step`/`durationMs`/`ok` 与 `fan_in_lock_wait_ms`（毫秒）/`lockHoldSecs`（**秒**）；改单位或把锁归属改回 `(task,runId)` 则需重算）、`LAST_REAFFIRMED`=2026-12-13、`MATCHING`=n/a、`CONSUMER`（谁按 + 运行命令 + 退出码 0/2/3 + 只读边界 + 测试面路径）。`bash plugin/scripts/capability-catalog.sh --summary` → `capability-catalog: 460 scripts | 460 declared | 0 unclassified | 453 ship`（新增脚本使 459→460、ship 452→453，unclassified 仍为 0）；`capability-catalog.ts --json` 里该行的 `question/cadence/invalidation/last_reaffirmed/matching/consumer` 六个键均非空、`ships:true`。
- [x] AC6 scoped 门 + 机械 fan-in 绿。
  - 证据（2026-12-13，本 worktree，`git merge --no-edit develop` 后 develop tip = `006110bf159caaab9e169f59a683417d16cf43df`）：`bash scripts/test.sh --for-task gap-fan-in-critical-path-readings --allow-thin` → **exit 0**，`ℹ tests 240 / pass 240 / fail 0`（duration 6932.7ms），scoped static checks 全 PASS（`test-framework-policy-check`、`test-group-downgrade-check`、`checked-in-write-check`、`capability-catalog`、`import-graph-check`、`sh-census-check`、`superseded-capability`、`mirror-pair-drift-check` 等），唯一非阻塞报告是 `dispatch-review-missing`（report-only + ledger，本轮不阻塞，与同族 `gap-ready-pool-starvation-readings` 同形）。`anti-drift-touches-check --task … --worktree … --merge-target develop` → `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches`，exit 0。**机械 fan-in 的绿由 driver 在本会话退出后执行 —— 该半边在 worker 会话内不可观测**（同族停在 `scoped 门 EXIT=0` + 交给机械 fan-in 的惯例；本会话如实标注这半边为 driver 提供，⛔ 不宣称已观测到）。

## DoD

- AC1–AC6 全绿；真实 run 点名 top 成本并给出具名 next action；⛔ 不以 fixture 冒充生产读数。
- 只读：不改调度、不写状态；后续真正的 fan-in 优化另立任务并需 A/B。

## Evidence

- 实现（任务分支 `task/gap-fan-in-critical-path-readings`，worktree `/home/yale/work/quay-worktrees/gap-fan-in-critical-path-readings`）：提交 `bf3e8f7be` = `plugin/scripts/fan-in-critical-path.ts`（新，688 行：per-step 聚合 + 锁 join + top-N + 具名 next action）、`plugin/test/fan-in-critical-path.test.mjs`（新，439 行 / 17 用例）、`plugin/scripts/capability-catalog-declarations.json`（六字段声明）。
- 只读自证：脚本只 `fs.readFileSync` 两个载体，无 `writeFile`/`appendFile`/`spawn`/`unlink`；不写 `tasks/**`、不写 `.quay/` 载体、不调 lifecycle/gate 动词、不碰锁文件或 worktree。测试 `read-only: the reported carriers are unchanged by a run` 对跑前跑后的两份载体字节与 `.quay` 目录项做 `deepEqual`。
- 单源复用（硬规则 5b）：百分位只有一份定义 —— `percentile`/`nearestRankIndex` 从 `dist-stats.ts` `import`（并 re-export，与 `duration-report.ts` / `fan-in-queueing-model.ts` 同一 import 面），⛔ 脚本内没有第二份 nearest-rank 算术。
- 构建前置：scoped 门首次运行报 `PREBUILT_DIST_MISSING`，按既有流程在本 worktree 内跑 `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist`（三条 exit 0）后重跑即绿。
- scoped-gate cache：`--write-scoped-gate-cache --task gap-fan-in-critical-path-readings --develop-sha 006110bf159caaab9e169f59a683417d16cf43df`。
- 观察（不是本任务的修复对象）：`fan-in-step-trace.jsonl` 里 suite 步有两种命名 —— 任务 fan-in 写 `suite-end`（n=1602），goal-merge fan-in 写 `suite`（n=57）；`suite-start`（n=1606）是 begin 侧的第三种拼写。本脚本的动作表按 `/^suite/` 家族匹配，故三种拼写都落到同一条具名 next action；但"同一步骤两种 step 名"本身会让任何按名精确分组的读数把它们当成两个步（本报告因此在 top3 里会同时出现 `suite-end` 与 `suite-recovery`，而不是一个合并的 suite 总量）——是否统一命名是另一个任务。

## Touches

- plugin/scripts/fan-in-critical-path.ts (new)
- plugin/test/fan-in-critical-path.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-fan-in-critical-path-readings.md

## Dark Axis

该轴仍暗,理由:新增一个只读聚合叶子与其测试，不改变调度或状态写入路径，不新增并发行为，无 L_D / L_G 读数可采。

## Dispatch review

reviewer: none
at: 2026-12-13
changed: plugin/scripts/fan-in-critical-path.ts (new) / plugin/test/fan-in-critical-path.test.mjs (new) / plugin/scripts/capability-catalog-declarations.json (六字段声明) —— 无调度面改动，无 reviewer 网关
