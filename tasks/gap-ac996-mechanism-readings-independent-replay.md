---
id: gap-ac996-mechanism-readings-independent-replay
title: AC-996 的机制三条读数由新鲜复跑独立重算（dup&lt;=1 / cat-file batch / 读函数仍被调用
  &gt;0），校验器能取假、读不到记未评估
status: todo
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

- [ ] AC1 `node scripts/ready-pool-overhead-replay.mjs --json` 退出码 0，输出 `evaluated:true`，且 `readings.max_dup_git_show_per_path<=1`、`readings.cat_file_batch_used===true`、`readings.read_task_status_calls>0`；三项实数值逐条贴进 Evidence。
- [ ] AC2 复跑是新鲜执行：`.quay/ac996-replay.json` 里 `ran_at` 晚于本次命令启动时刻、`develop_sha` 等于执行时刻的 `git rev-parse develop`，一条 `node -e` 同时断言两者并退出 0。
- [ ] AC3 校验器能取假（负控制）：对三份被篡改的载体夹具（`max_dup=3` / `cat_file_batch_used=false` / `read_task_status_calls=0`）分别运行校验器，三次都必须 exit 1 且分别指出对应键名；三次的退出码与 stderr 首行逐条贴进 Evidence。
- [ ] AC4 未评估态可区分：把沙箱根指向一个不存在的目录时，命令 exit 3 且输出 `evaluated:false` + 非空 `reason`，⛔ 不返回 0，⛔ 不返回全 0 读数。
- [ ] AC5 `node --test scripts/ready-pool-overhead-replay.test.mjs` 全绿，且该测试只使用 `mktemp` 临时夹具，⛔ 不读仓库根的 `.quay/` 目录。

## Definition of Done

- [ ] `scripts/ready-pool-overhead-replay.mjs` 与 `scripts/ready-pool-overhead-replay.test.mjs` 落在 develop；复跑器不 import、不改写 `ready-pool-check.ts` / `task-schema.ts`，只执行它们。
- [ ] Evidence 里把复跑器本次的三条读数与 `.quay/ready-pool-apply-overhead-ab.json` 的 `after` 三项并列贴出；两者不一致时以复跑器为准并写明差异。
- [ ] Evidence 记下复跑时刻与 `git rev-parse develop` 的提交号，使下一次复跑有可比基线。
- [ ] 实现未落地或计数出口缺席时，复跑器只输出 `evaluated:false`，⛔ 不以补零、跳过或「看起来更快」冒充通过。

## Touches

- `scripts/ready-pool-overhead-replay.mjs`
- `scripts/ready-pool-overhead-replay.test.mjs`
- `.quay/ready-pool-apply-overhead-ab.json`
- `tasks/gap-ac996-mechanism-readings-independent-replay.md`
