---
id: gap-ac996-mechanism-readings-independent-replay
title: AC-996 的机制三条读数由新鲜复跑独立重算（dup&lt;=1 / cat-file batch / 读函数仍被调用
  &gt;0），校验器能取假、读不到记未评估
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-ready-pool-apply-zero-promotion-fixed-overhead
goal_ac: AC-996
---
**type:** proposal

## Proposal

AC-996（GOAL-921）读的三条读数是**机制读数**，不是变快读数：`after.max_dup_git_show_per_path<=1`（同一 `tasks/<id>.md` 路径被 `git show` 重复读取折叠到至多一次）、`after.cat_file_batch_used===true`（依赖集读取确实走 `git cat-file --batch`）、`after.read_task_status_calls>0`（快不是靠把读者删掉换来的）。

这三条目前唯一的产出方是 `.quay/ready-pool-apply-overhead-ab.json`，而它的生产者在**同一次改动里实现机制又自己判读机制**——那是自证：它证明脚本愿意写这三个键，不证明改动后的生产路径上真的只剩一次读取。GOAL-921 的退出条件 5 明文要求「每条结论的载体都能被独立重跑；读不到载体时记未评估，不得记通过」，本任务就是那一次独立重跑：**不改任何实现**，只在一个新鲜沙箱里重新执行一次 `ready-pool-check --apply`，用**另外一条判据**重算这三条，并把结果连同 `develop` 提交号落盘成可被下一次复跑对照的载体。

<!-- dedup-ref -->
同机制的 `gap-ready-pool-apply-zero-promotion-fixed-overhead` 已在 `ready`（即将派发），它做的是**机制落地**（改 `ready-pool-check.ts` / `task-schema.ts`）。**保持分开，不合并**，两个理由：①两者的验收对象不同——它的验收是「实现改对了」，本任务的验收是「落地后独立重跑仍然成立」，本任务能独立取假；②它已 `ready` 在飞，把它改写成复跑器会丢掉实现，改写方向不成立。本任务声明 `depends_on` 指向它，因此在它 done 之前不可派发。

## Contract

C1（新鲜执行，不是读旧文件）：`scripts/ready-pool-overhead-replay.mjs` 必须在 `mktemp -d` 构造的独立 workspace 里**实际执行**一次 `ready-pool-check --apply` 并把本次结果写成 `.quay/ac996-replay.json`（含 `ran_at`、`develop_sha`、`readings`）。⛔ 不得把 `.quay/ready-pool-apply-overhead-ab.json` 的 `after` 原样抄进自己的读数当结论。

C2（三条读数各有测量面，且与实现解耦）：复跑器只**执行**实现、不 import 也不改写 `ready-pool-check.ts` / `task-schema.ts`。`max_dup_git_show_per_path` 与 `cat_file_batch_used` 从注入 `PATH` 的 `git` 垫片按 argv 观察（`show <ref>:tasks/<id>.md` 按路径聚合并取最大值；出现 `cat-file --batch` 即置真）；`read_task_status_calls` 取自本次执行暴露的计数出口。**若计数出口不存在 ⇒ 该条记未评估**，⛔ 不以 0 顶上（缺值 = 未查，硬规则 6）。

C3（三态，⛔ 不折叠）：输出 `{evaluated:true, readings:{…}}` 或 `{evaluated:false, reason:"<…>"}`。读不到载体、沙箱构建失败、实现尚未落地时一律走后者，⛔ 不得输出与合格同形的值（硬规则 3b）。

C4（可重跑）：同一命令连续执行两次，三条读数在同一 `develop` 上一致（允许抖动时记录两次取值并按上界判定）。

measure   `.quay/ac996-replay.json` 的 `readings.max_dup_git_show_per_path` / `readings.cat_file_batch_used` / `readings.read_task_status_calls`
band      `max_dup<=1` 且 `cat_file_batch_used===true` 且 `read_task_status_calls>0`，三者同时成立才算通过
invariant `replay_is_fresh_execution = 1`（载体里的 `ran_at` 晚于命令启动、`develop_sha` 等于执行时刻的 `git rev-parse develop`）
invariant `validator_can_go_red = 1`（三份被篡改的夹具各自使校验器 exit 1，且指出对应键）
invoke    `node scripts/ready-pool-overhead-replay.mjs --json`
control   三份被篡改的载体夹具（`max_dup=3` / `cat_file_batch_used=false` / `read_task_status_calls=0`）与一个不存在的沙箱根（必须 exit 3 且 `evaluated:false`）
resume    先落校验器与其负控制（可在实现未落地时独立变红），再接沙箱执行，最后接计数出口

## Acceptance Criteria

- [x] AC1 `node scripts/ready-pool-overhead-replay.mjs --json` 退出码 0，输出 `evaluated:true`，且 `readings.max_dup_git_show_per_path<=1`、`readings.cat_file_batch_used===true`、`readings.read_task_status_calls>0`；三项实数值逐条贴进 Evidence。
- [x] AC2 复跑是新鲜执行：`.quay/ac996-replay.json` 里 `ran_at` 晚于本次命令启动时刻、`develop_sha` 等于执行时刻的 `git rev-parse develop`，一条 `node -e` 同时断言两者并退出 0。
- [x] AC3 校验器能取假（负控制）：对三份被篡改的载体夹具（`max_dup=3` / `cat_file_batch_used=false` / `read_task_status_calls=0`）分别运行校验器，三次都必须 exit 1 且分别指出对应键名；三次的退出码与 stderr 首行逐条贴进 Evidence。
- [x] AC4 未评估态可区分：把沙箱根指向一个不存在的目录时，命令 exit 3 且输出 `evaluated:false` + 非空 `reason`，⛔ 不返回 0，⛔ 不返回全 0 读数。
- [x] AC5 `node --test scripts/ready-pool-overhead-replay.test.mjs` 全绿，且该测试只使用 `mktemp` 临时夹具，⛔ 不读仓库根的 `.quay/` 目录。

## Definition of Done

- [ ] `scripts/ready-pool-overhead-replay.mjs` 与 `scripts/ready-pool-overhead-replay.test.mjs` 落在 develop；复跑器不 import、不改写 `ready-pool-check.ts` / `task-schema.ts`，只执行它们。（待外部）
- [x] Evidence 里把复跑器本次的三条读数与 `.quay/ready-pool-apply-overhead-ab.json` 的 `after` 三项并列贴出；两者不一致时以复跑器为准并写明差异。
- [x] Evidence 记下复跑时刻与 `git rev-parse develop` 的提交号，使下一次复跑有可比基线。
- [x] 实现未落地或计数出口缺席时，复跑器只输出 `evaluated:false`，⛔ 不以补零、跳过或「看起来更快」冒充通过。

## Verification

独立复跑（本任务新增 `scripts/ready-pool-overhead-replay.mjs`，2026-12-19 11:38Z，本机；`ready-pool-check --apply --json` 在 `mktemp -d` 沙箱里实际执行，实现只被执行、未 import / 未改写）：

| 读数 | 新鲜复跑（本次） | `.quay/ready-pool-apply-overhead-ab.json` 的 `after` |
|---|---|---|
| `max_dup_git_show_per_path` | 0 | 0 |
| `cat_file_batch_used` | true | true |
| `read_task_status_calls` | 40 | 40 |

两者三项逐条一致（无差异）。`after` 的来源与时刻：`.quay/ready-pool-apply-overhead-ab.json` 于 2026-12-19T11:39:06.593Z 在本 worktree 由 `plugin/test/ready-pool-apply-overhead-ab.mjs` 重新生成（`after.wall_ms=894`、`after.git_spawns=27`、`after.promotions_applied=0`、`parity.keys_compared=8`、`parity.mismatches=0`）。⚠️ 该次生成时基线 `develop` **已含**本机制，所以载体 `before` 臂不再是被修复前的代码（`before` 也读到 `dup=0 / batch=true`，`before.wall_ms=968`）；修复前的 `before` 读数（`before.git_spawns=4077`、`git_show_calls=4042`、`max_dup=42`、`batch=false`）记录在 `tasks/gap-ready-pool-apply-zero-promotion-fixed-overhead.md` 的 `## Verification`，本任务不重算它、也不据它下结论。

复跑时刻与基线：`ran_at=2026-12-19T11:38:11.783Z`，`develop_sha=90ce6ee931c614fb0e98b0b269a7ba4b00671c42`（= 执行时刻 `git rev-parse develop`），下一次复跑可对照同一命令与同一载体。

- AC1：`node scripts/ready-pool-overhead-replay.mjs --json` ⇒ exit 0，`{"evaluated":true,"passed":true,"readings":{"max_dup_git_show_per_path":0,"cat_file_batch_used":true,"read_task_status_calls":40}}`。
- AC2：`ran_at` 晚于本次命令启动（`ranLater=true`）且 `develop_sha` 等于执行时刻 `git rev-parse develop`（`shaMatches=true`），一条 `node -e` 同时断言两者 ⇒ exit 0。
- AC3：三份篡改载体分别 `--validate` ⇒ exit 1，stderr 首行依次为 `readings.max_dup_git_show_per_path (expected <= 1, got 3)` / `readings.cat_file_batch_used (expected true, got false)` / `readings.read_task_status_calls (expected > 0, got 0)`；未篡改载体 ⇒ exit 0（正向控制）。
- AC4：`--sandbox-root <不存在的目录>` ⇒ exit 3，`{"evaluated":false,"reason":"sandbox root does not exist: …"}`，不写载体、输出无 `readings` 键。
- AC5：`node --test scripts/ready-pool-overhead-replay.test.mjs` ⇒ exit 0，11/11 pass（~1.1s）；夹具全部在 `mkdtemp` 私有目录，未读仓库根 `.quay/`。

DoD 未评估态：实现缺席（CLI 文件不存在）、`--apply` 非零退出、stdout 非 JSON、`git_read_stats.calls` 缺席、`git` 垫片观测到 0 次 spawn —— 全部返回 `evaluated:false` + 非空 `reason`（exit 3）且不写载体；其中「计数出口缺席」与「沙箱根不存在」两个控制臂已由 AC5 的单测/子进程用例钉住。⛔ 任何一条都不以补零或「看起来更快」冒充通过。

**ADR-007 dark-axis record**

该轴仍暗,理由:本任务只新增 scripts/ 下的复跑器与其测试（执行既有实现，不新增或改变 packages/ 与 plugin/scripts 的模块依赖结构），故不产出 L_D/L_G 读数。

## Touches

- `scripts/ready-pool-overhead-replay.mjs` (new)
- `scripts/ready-pool-overhead-replay.test.mjs` (new)
- `tasks/gap-ac996-mechanism-readings-independent-replay.md`
