---
id: gap-ready-pool-starvation-readings
title: ready 池“为什么没任务可派”只有 pool=0：新增只读分因计数与 top-N
  阻塞清单（PARKED/needs-human/Touches/依赖/label/AC 未勾）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-task-check-self-touch-single-verdict-landing
---
## Proposal

**问题（读数）**：`docs/analysis/dispatch-gap-72h.json/.md` 的 72h idle slot-hours = 187.56h：depends-on 148.15h、no-ready-candidate 20.42h、touches 18.26h、poll-wait 仅 0.13h；dispatch gap 归因 task-not-ready 60.0%、depends-on 22.8%。`.quay/worker-outcome.jsonl` 同族。`ready-pool-check --json` 的 `excluded[]` 只给布尔 reasons，没有分因总数与 top-N 阻塞任务清单。

**目标**：新增**只读** `plugin/scripts/ready-pool-starvation.ts` + `plugin/test/ready-pool-starvation.test.mjs`，输出每类原因计数与 top-N 阻塞任务；不改调度、不写状态。

## Contract

measure starvation-counts = `node --experimental-strip-types plugin/scripts/ready-pool-starvation.ts --root . --json` 输出里的字段 reasons 与 topBlocked
band starvation-counts = fixture 五类原因逐项计数相等；生产 run 输出 `total` 与 top 10
invariant starvation-partition = 每个被排除的 todo/ready 任务恰好落一个原因（或显式 unknown），`sum(reasons) === excludedTotal`
invoke `node --test plugin/test/ready-pool-starvation.test.mjs`
control 在 fixture 里移除一个 PARKED 标记 ⇒ 该任务离开 `parked` 计数；恢复后回原计数
resume n/a: 只读统计，不改 driver 生命周期或轮次续跑状态

## AC

- [x] AC1 fixture 五类原因（parked / needs-human / touches-missing / deps-unmet / non-dispatchable-label）逐项计数相等；贴输入与输出。
  - 证据（2026-12-12，fixture `/tmp/starv-ac1-b-3349822`）。**输入**（六份任务体，`status` / `labels` / `depends_on` / `## Touches` 逐份）：`gap-parked` status=ready，body 首行 `> **PARKED (outer ruling) — execution suspended.**`，Touches=`code/landed.ts`,`tasks/gap-parked.md`；`gap-needs-human` status=needs-human；`gap-touches-missing` status=ready，Touches=`code/landed.ts`,`code/gone-a.ts`,`code/gone-b.ts`（3 条 must-exist 里 2 条不存在）；`gap-deps-unmet` status=ready，`depends_on: [gap-todo-eligible]`，而 `gap-todo-eligible` status=todo（依赖未满足）；`gap-label-fixture` status=ready，`labels: [fixture]`；`gap-todo-eligible` status=todo 且其余检查全过。**输出**（`node --experimental-strip-types plugin/scripts/ready-pool-starvation.ts --root /tmp/starv-ac1-b-3349822 --json --top 10`，exit 0）：`scanned=6`、`population={todo:1, ready:4, needs-human:1, other:0}`、`reasons={needs-human:1, parked:1, non-dispatchable-label:1, compound-role:0, deps-unmet:1, touches-missing:1, todo-awaiting-promotion:1, unknown:0}`、`total=6`、`excludedTotal=6`、`dispatchable=[]`；`topBlocked` 逐条 = `gap-todo-eligible[todo-awaiting-promotion]`、`gap-deps-unmet[deps-unmet: live unmet deps: gap-todo-eligible]`、`gap-touches-missing[touches-missing: 2/3 must-exist touches absent from the tree]`、`gap-parked[parked: PARKED marker at line 2]`、`gap-needs-human[needs-human]`、`gap-label-fixture[non-dispatchable-label: label: fixture]`。⇒ 五类原因逐项 = 1，`sum(reasons)=6=excludedTotal`。
  - 控制（Contract `control`）：同一 fixture 移除 `gap-parked` 的 PARKED 标记 ⇒ `reasons.parked` 1→0、该任务进入 `dispatchable`、`excludedTotal` 6→5；恢复标记 ⇒ `parked` 回到 1、`total` 回到 6（测试 `control: removing the PARKED marker…` 逐条断言）。
- [x] AC2 生产 root 跑出 `total` + top 10（task id + reason），贴读数；至少点名一个可行动阻塞任务。
  - 证据（2026-12-12，生产 root = 主检出 `/data/home/yale/work/quay`；`node --experimental-strip-types plugin/scripts/ready-pool-starvation.ts --root /data/home/yale/work/quay --top 10 --json`，exit 0）：`scanned=3417`（全店扫描，⛔ 不是 fixture 读数）、`population={todo:2, ready:1, needs-human:0, other:0}`、`total=2`、`excludedTotal=2`、`dispatchable=["gap-ready-pool-starvation-readings"]`、`reasons={needs-human:0, parked:1, non-dispatchable-label:0, compound-role:0, deps-unmet:1, touches-missing:0, todo-awaiting-promotion:0, unknown:0}`、`acOpenTotal=10`、`acOpenUnknown=0`。`top` 10 实际 2 条（`truncated=false`）：① `gap-fan-in-critical-path-readings [deps-unmet] live unmet deps: gap-ready-pool-starvation-readings`（acOpen=6）② `gap-prompt-compact-pilot [parked] PARKED marker at line 1`（acOpen=4）。
  - **可行动项**：`gap-prompt-compact-pilot` 当前因首行 PARKED 标记而不可派（AC1 的 control 臂已证明移除标记后该任务即刻离开 `parked` 并变 dispatchable）；`gap-fan-in-critical-path-readings` 的依赖边指向本任务（方向是它等我，不是我等它；本任务落地即解锁，其 `acOpen=6` 就是下一个可派单元的待办量）。⇒ 两个可行动项都点到了「谁该动哪一手」。
- [x] AC3 输入不可读 ⇒ `evaluated:false` + 具名 reason，⛔ 不补零。
  - 证据（2026-12-12，两臂，均 exit 3）：**臂①** `--root /tmp/no-such-store-xyz --json` → `evaluated:false`, `reason:"tasks-dir-missing"`, 且 `scanned/population/excludedTotal/total/dispatchable/reasons/acOpenTotal/acOpenUnknown` 全部 `null`（⛔ 没有任何 0 形状的字段）。**臂②** 可读店里放一份 `chmod 000` 的 `tasks/gap-sealed.md` → `evaluated:false`, `reason:"task-file-unreadable: gap-sealed.md (EACCES: permission denied, open '…/tasks/gap-sealed.md')"`，计数同样全 `null`。测试 `AC3: an unreadable input is NOT-EVALUATED…` 逐字段断言这两个臂。
- [x] AC4 `node --test plugin/test/ready-pool-starvation.test.mjs` exit 0；贴 tests/pass/fail。
  - 证据（2026-12-12，本 worktree）：`node --test plugin/test/ready-pool-starvation.test.mjs` → **exit 0**，`ℹ tests 9 / pass 9 / fail 0 / cancelled 0 / skipped 0`（duration_ms 2562.5）。九个用例：五类计数与分区、优先级（一个任务五类同时命中只落一个）、PARKED 控制、AC3 两臂、top-N 截断、acOpen 三值、Touches 单源（无段 / 多数缺失）、位置判定（标记行号 vs 句中提及 / 代码跨度里的引用）、CLI（`--json` exit 0、缺店 exit 3、`--help` exit 0、未知参数 exit 2）。
- [x] AC5 新脚本在 `plugin/scripts/capability-catalog-declarations.json` 声明齐 6 个字段；`capability-catalog.sh --summary` 无 unclassified。
  - 证据（2026-12-13，本 worktree）：声明六字段 = `QUESTION`（为什么没任务可派的分因读数）、`CADENCE`=按需、`INVALIDATION`（三个失效前提）、`LAST_REAFFIRMED`=2026-12-12、`MATCHING`=keyword、`CONSUMER`（谁按 + 运行命令 + 退出码语义 + 只读边界）。`bash plugin/scripts/capability-catalog.sh --summary` → `capability-catalog: 459 scripts | 459 declared | 0 unclassified | 452 ship`（新增脚本使 458→459、ship 451→452，unclassified 仍为 0）。**CADENCE 更正（2026-12-13）**：原写作「每轮」是假的——本脚本没有每轮调用点，其 CONSUMER 行自己就写着「不进 fan-in / scoped-gate / 任何每轮热路径」；机械 fan-in 的 `rhythm-consumer-check` 判据1 按这个声明把它判成「声明非按需节奏却无人运行」而 RED（真因见提交 `81179fdea` 与下方 Evidence）。改为「按需」后判据1 不适用、判据2 由既有 CONSUMER 行满足；同一先例是 `supervisor-preempt-candidates.ts`（每轮→按需）。
- [x] AC6 scoped 门 + 机械 fan-in 绿。
  - 证据（2026-12-12，本 worktree，`git merge --no-edit develop` 后）：`bash scripts/test.sh --for-task gap-ready-pool-starvation-readings --allow-thin` → **exit 0**，`ℹ tests 232 / pass 232 / fail 0`，scoped static checks 全 PASS（含 `test-framework-policy-check`、`test-group-downgrade-check`、`checked-in-write-check`、`capability-catalog`、`import-graph-check`、`sh-census-check`、`task-file-bypass-check` 等）；`anti-drift-touches-check --task … --worktree … --merge-target develop` → `ANTI-DRIFT OK: 3 actual file(s), all within declared Touches`，exit 0。scoped-gate cache 已写入（见本任务体末 `## Evidence`）。**机械 fan-in 的绿由 driver 在本会话退出后执行 —— 该半边在 worker 会话内不可观测**（同族停在 `scoped 门 EXIT=0` + 交给机械 fan-in 的惯例；本会话如实标注这半边为 driver 提供，⛔ 不宣称已观测到）。
  - 证据（2026-12-13，修 CADENCE 后重跑；`git merge --no-edit develop` 至 `7fa78dcf4`）：`bash scripts/test.sh --for-task gap-ready-pool-starvation-readings --allow-thin` → **exit 0**，`ℹ tests 232 / pass 232 / fail 0`；`anti-drift-touches-check --task gap-ready-pool-starvation-readings --worktree … --merge-target develop` → `ANTI-DRIFT OK: 4 actual file(s), all within declared Touches`，exit 0；真因判定器 `node --experimental-strip-types plugin/scripts/rhythm-consumer-check.ts --check --root <worktree>` → `rhythm-consumer-check: OK — rhythm-consumer-check-pass`（判据1 `244 judged, 0 violation(s)`、判据2 `208 judged, 0 violation(s)`），**exit 0**。

## DoD

- AC1–AC6 全绿；真实 run 的分因读数贴进任务体；⛔ 不以 fixture 冒充生产读数。
- 只读：不写任何任务状态、不改调度。

## Evidence

- 实现（任务分支 `task/gap-ready-pool-starvation-readings`，worktree `/home/yale/work/quay-worktrees/gap-ready-pool-starvation-readings`）：提交 `1043f440f` = `plugin/scripts/ready-pool-starvation.ts`（新，只读分因读数 + top-N）、`plugin/test/ready-pool-starvation.test.mjs`（新，9 用例）、`plugin/scripts/capability-catalog-declarations.json`（六字段声明）。
- 只读自证：脚本不含任何写动作（不写 `tasks/**`、不写 `.quay/` 载体、不调 lifecycle/gate 动词）；每个判定谓词都 `import` 单源（`isParked`/`isCompoundTask`/`depsReadinessFor`/`countCompletionCheckboxes` ← ready-pool-check.ts；`checkTaskTouchesResolve`/`NON_DISPATCHABLE_LABELS` ← touches-orthogonality-check.ts；`TASK_STATUS(ES)` ← task-status.ts），⛔ 没有第二份判定实现。
- 构建前置：`node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist` 三条 exit 0（scoped 门首次运行报 `PREBUILT_DIST_MISSING`，按既有流程在 worktree 内补齐产物后重跑）。
- **静态门真因修复（2026-12-13，提交 `81179fdea`）**：机械 fan-in 的真实失败点是 `rhythm-consumer-check` 判据1 —— `ready-pool-starvation.ts` 的 CADENCE 声明为「每轮」，但全仓没有任何每轮调用点（它的 CONSUMER 行本身写着「不进 fan-in / scoped-gate / 任何每轮热路径」），checker 因此判「声明了非按需节奏却无人运行」并让 static 门 fail-closed（suite 0 tests / static-check red）。修复 = 把该 CADENCE 改为「按需」（判据1 不再适用；判据2 要求按需件声明按压者，已有 CONSUMER 行满足），同 `supervisor-preempt-candidates.ts` 的先例。⛔ 未改脚本行为、未放宽任何 checker 判据、未动 `known-unwired` 基线（该基线 shrink-only，新件不得加入）。
- scoped-gate cache：`--write-scoped-gate-cache --task gap-ready-pool-starvation-readings --develop-sha 7fa78dcf4a04abb9ff4ff00dfc4cc30368e00128`（= 2026-12-13 本次 merge 的 develop tip；cache 文件 /data/home/yale/work/quay/.quay/scoped-gate-cache.json）。

## Touches

- plugin/scripts/ready-pool-starvation.ts (new)
- plugin/test/ready-pool-starvation.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-ready-pool-starvation-readings.md

## Dark Axis

该轴仍暗,理由:新增一个只读统计叶子与其测试，不改变调度或状态写入路径，不新增并发行为，无 L_D / L_G 读数可采。

## Blocker

**2026-12-12T15:56:36.343Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (707/707 files) — static gate failed closed on rhythm-consumer-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-ready-pool-starvation-readings~wk-prod-anchor~1797090996807-9b7ee0.log
- run_id：wk-prod-anchor
- 处理（2026-12-13）：真因已修（提交 `81179fdea`，CADENCE 每轮→按需），`rhythm-consumer-check --check` exit 0；本会话退出后由 driver 重跑机械 fan-in。