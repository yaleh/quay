---
id: gap-instrument-decay-catch-up-develop-condition-expired
title: "instrument-decay: catch-up-develop 的 conditional-on-input
  条件失效（goal/GOAL-926 存在）而真实触发仍为 0 —— 条件读分支存在性（必要非充分），须改读「任务解析到 goal 分支且已开始
  fan-in」"
status: ready
labels:
  - gap
  - defect
  - meta
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**结论｜本组仍暗；声明的成因（本地没有 `goal/*` ref）已经消失，但本步的真实触发（某条任务的 `resolveTaskMergeTargetDetail` 解析为 `goal/<GOAL>`）今天仍为 0。** 2026-12-21T04:26:40.826Z GOAL-926 以 `branch: true` 激活，04:26:42Z 创建 `goal/GOAL-926` ⇒ 条件命令的第三条子句当场为假 ⇒ 检测器把 `catch-up-develop` 报成 `rate-stopped`。本任务要把「不可达」的证明从**分支存在性**（必要）换成**任务解析到 goal 分支并已开始 fan-in**（充分），或——若修复当轮该触发已真的发生——按写手腐烂收口。

### 一、当前读数（2026-12-21T06:04Z，主检出 `/data/home/yale/work/quay`，HEAD `dc2a03933`，分支 `author`）

`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`：

```
ok:false evaluated:true decayedCount:1 adjudicatedCount:9 totalRecords:42993 freshest=2026-12-21T06:00:04.198Z
decayed:
  catch-up-develop  kind=rate-stopped  count=112  lastWrite=2026-10-29T23:56:43.503Z
    detail="condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"
```

条件命令 `CATCH_UP_DEVELOP_CONDITION_CMD` 在仓库根直接 `sh -c` 重跑 ⇒ **exit 1**。三条子句逐条：

- ① 窗口（本组末次写入之后）内 ≥1 条 `merge-develop`：**成立** —— 末次写入之后载体有 21,202 条（`kind:"goal-merge"` 已按 `skipKind` 排除），其中 `merge-develop` 1,994 条。
- ② `git branch --list 'goal/*'` 成功执行：**成立**。
- ③ 本地 `goal/*` ref 恰 0 条：**不成立** —— 实读 `refs/heads/goal/GOAL-926`（`1f53f4b46`「goals: AC-1041 create by cli」，2026-12-21T04:26:05+08:00；reflog：`created from 1f53f4b46`，2026-12-21 12:26:42 +0800）。

### 二、写手路径在场，但上一次真实写入之后没有再被触发过

- `plugin/scripts/worker-fan-in.ts:5006-5007` 在 HEAD 与 `develop` 上逐字相同：`if (mergeTarget !== "develop") { a = await step("catch-up-develop", ["git","-C",worktree,"merge","--no-edit","develop"], 120_000); if (!a.ok) return fail("catch-up-develop", a); }`。
- 本组 112 条写入落在 2026-10-03T11:18:53.204Z..2026-10-29T23:56:43.503Z；末条 `event:"step-end"` 的 `task=gap-goal912-merge-suite-gitignore-blanket-and-l1-test-stale`，与上一轮 branch-mode 活动（最后一条 `kind:"goal-merge"` 2026-10-30T00:22:04.943Z，GOAL-912 `branch-delete`）同期 ⇒ 写手在上一轮活动结束时仍活着。
- 节奏（可重算，⛔ 不冻结进检测器）：112 条写入的间隔中位 0.02h / p90 3.30h / 最大 446.66h（18.61 天）；今天静默 52.26 天 ≈ 2.81× 自身历史最大间隔。

### 三、真实可达性今天为 0（本条的关键读数）

用**单一解析函数** `resolveTaskMergeTargetDetail`（`plugin/scripts/worker-driver.ts:3540`）枚举 `tasks/*.md` 中 `goal_ac:` 非空者可落地目标，实跑：

```
tasks/*.md 总数                   3684
带 goal_ac: 行                    592（其中 1 条为空串，reason = no-goal-ac）
reason 直方图                     {"goal-not-active":478,"not-branch-mode":113,"no-goal-ac":1}
解析为 goal-branch 的任务         0 条（清单为空）
其中已开始 fan-in（有 merge-develop 记录）的 goal-branch 任务   0 条
```

⇒ 今天**没有任何一条任务**能落到 `goal/<GOAL>`：`goal/GOAL-926` 虽存在，但 GOAL-926 的九条判据 AC-1033..AC-1041 全为 `draft`，且 `tasks/` 中 `goal_ac:` 指向它们的任务 0 条（`tasks/gap-goal926-draft-ac-set-invisible-to-sufficiency-judge.md` 的立案读数同口径）。解析链 `task → goal_ac → AC.goal → active ∧ branch:true → ref 存在` 在**第一环**就断（`no-goal-ac`），分支存在性只覆盖最后一环。

### 四、要修的形状

条件用「分支存在性」代替「可达性」：分支是**必要**条件，不是**充分**条件。GOAL-926 建分支那一刻起，检测器会在每一次运行里把本组报成腐烂，直到某条任务真的链上它——而那条任务可能在数小时或数天后才出现。收口方式由修复当轮的 AC2 实读决定：

- **分支 A（goal-branch 解析数 = 0，或解析数 > 0 但没有任何 goal-branch 任务已开始 fan-in）**：把条件第三条子句改成真实可达性——窗口内存在「解析到 goal 分支 ∧ 同 task 已有 `merge-develop` 记录」的任务时，该 task 必须也有 `catch-up-develop` 记录，否则 exit 1；满足不了这个前提（没有任何 goal-branch 任务开始过 fan-in）⇒ exit 0。⛔ 不得退回「某分支存在即红」（本次的假阳面），⛔ 也不得改成「有分支即绿」（那会把真正的写手腐烂弄瞎）。解析链任一环读不到（`tasks/`、`goals/`、git 读失败）⇒ **exit 1**，⛔ 不得与「零个 goal-branch 任务」同值（硬规则 3b/6）。
- **分支 B（≥1 条任务解析到 goal 分支且载体里已有该 task 的 `merge-develop` 记录，而本组没有对应写入）**：缺席**不再有解释**，按写手腐烂处理——定位 `mergeTarget` 从派发到 fan-in 的实际取值（`resolveTaskMergeTargetDetail` 的 caller、worktree 分叉点、fan-in 入口）并修写手路径；⛔ 不得靠改裁定把它压下去。

两条分支共用同一对控制：**负控制**＝一条任务解析到 goal 分支 + 已开始 fan-in + 没有它的 `catch-up-develop` ⇒ 必须报 decayed；**正控制**＝没有 goal-branch 任务开始过 fan-in ⇒ explained-absent，且读数照常出现在 `adjudicated[]`（count/lastWrite 不得消失，硬规则 3b）。**生产载体**（`.quay/fan-in-step-trace.jsonl`）上的 `condition.exitCode===0` 是正控制的验收读数；fixture 只用来证明负控制能取到 exit 1（⛔ 不是测量，硬规则 4 推论三）。

### 五、dedup 与粒度

<!-- dedup-ref --> 既有任务与本任务的关系（全部 done，非重复立案）：`gap-cross-project-dogfood-quay-self-usage-c1-naaczr`（把本组从 `rare-by-design` 改为本条件式，并钉上「出现任一 goal/* ref ⇒ exit 1」的负控制 —— 本次读到的正是这条负控制按设计触发）、`gap-instrument-decay-fan-in-step-trace-adjudications-expired`（2026-12-12 批次续期，当时明确不碰已续期到 2027-01-08 的本组）、`gap-goal-branch-catch-up-develop-at-landing` / `gap-ac322-goal-branch-catchup-landing-real-reading`（写手路径的落地）。按硬规则 5b 在当前 HEAD 复核：载体仍暗（`decayedCount=1`，本组 count/lastWrite 与 2026-12-04 立案读数逐字相同），写手仍在 HEAD 上 ⇒ done ≠ absent；本次的缺陷是**条件读数的代理量选择**，不是重复。

<!-- dedup-ref --> 合并判断 = separate：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts --touches plugin/test/instrument-decay-check.test.mjs --json` 的 `peers[]` 为空、`mentions[]` 为空。

## AC

- [x] AC1（现状复现，生产载体）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言 `decayedCount===1`、`decayed[]` 恰含 `{group:"catch-up-develop",kind:"rate-stopped",count:112,lastWrite:"2026-10-29T23:56:43.503Z"}`、其 `detail` 匹配 `/condition command did not hold \(exit 1\)/`；另跑 `node --experimental-strip-types --input-type=module -e 'import {spawnSync} from "node:child_process"; import {CATCH_UP_DEVELOP_CONDITION_CMD as C} from "./plugin/scripts/instrument-decay-check.ts"; const r=spawnSync("sh",["-c",C],{encoding:"utf8"}); console.error("condition exit="+r.status); process.exit(r.status===1?0:1)'` 断言**外层 exit 0**（即条件本身 exit 1）。贴出 `decayed[]` 全文、`freshest`、`totalRecords`。判据可假：任一条本组恢复写入或条件转 exit 0，读数即改变。 ⇒ **实读通过**：`decayedCount=1`、`decayed[]=[{"group":"catch-up-develop","kind":"rate-stopped","count":112,"lastWrite":"2026-10-29T23:56:43.503Z","detail":"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}]`、`freshest=2026-12-21T06:00:04.198Z`、`totalRecords=42993`；条件命令 `condition exit=1`、外层 `OUTER_EXIT=0`（见 Evidence AC1）。

- [x] AC2（真实可达性枚举，三态不是布尔）用单一解析函数枚举任务落地目标并贴出四个数：① `tasks/*.md` 总数；② 带 `goal_ac:` 行（含空串）的条数；③ `resolveTaskMergeTargetDetail` 的 reason 直方图（必须逐项列出 `no-goal-ac` / `task-unreadable` / `ac-unreadable` / `goal-unreadable` / `goal-not-active` / `not-branch-mode` / `branch-absent` / `goal-branch` 中出现的项与计数）；④ `goal-branch` 解析清单（id + mergeTarget）以及其中**已开始 fan-in**（载体里同 task 有 `merge-develop` 记录）的条数。参考命令：`node --experimental-strip-types --input-type=module -e 'import fs from "node:fs"; import {resolveTaskMergeTargetDetail as r} from "./plugin/scripts/worker-driver.ts"; const h={},gb=[]; let n=0; for(const f of fs.readdirSync("tasks").filter(x=>x.endsWith(".md"))){const raw=fs.readFileSync("tasks/"+f,"utf8"); if(!/^goal_ac:/m.test(raw))continue; n++; const id=f.replace(/\.md$/,""); const res=r(id,process.cwd()); h[res.reason]=(h[res.reason]||0)+1; if(res.reason==="goal-branch")gb.push([id,res.mergeTarget]);} console.log(JSON.stringify({withGoalAc:n,reasons:h,goalBranch:gb}))'`，再按载体逐条判定 `goalBranch` 里的 task 是否有 `merge-develop` 记录。⛔ 导入失败/读取失败 ⇒ 本条不通过，不得把「读不懂」写成「0 条」（硬规则 3b/6）。判据可假：任何一条任务被链到 active branch-mode goal 且 ref 在，③④ 即改变。 ⇒ **实读通过（2026-12-21T06:20:39Z，主检出）**：①`tasksTotal=3685`；②`withGoalAc=592`；③`{"goal-not-active":478,"not-branch-mode":113,"no-goal-ac":1}`（其余 reason 均为 0 条，未出现）；④`goalBranch=[]` ⇒ 解析为 goal-branch 0 条、其中已开始 fan-in 的 0 条（见 Evidence AC2）。

- [x] AC3（机制落点，二选一，由 AC2 读数决定；贴 `git diff`）**分支 A**：只改 `CATCH_UP_DEVELOP_CONDITION_CMD` 的第三条子句为「窗口内存在『解析到 goal 分支 ∧ 同 task 已有 `merge-develop`』的任务，则该 task 必须也有 `catch-up-develop` 记录，否则 exit 1；否则 exit 0」，并在注释里写明「分支存在是必要非充分」与解析链各环；解析链任一环读不到 ⇒ exit 1。**分支 B**：不改裁定，定位并修写手路径（写出 `mergeTarget` 的实际取值来源与修复点），使该 task 的 fan-in 真的写 `catch-up-develop`。无论哪支：`reason` 不得携带任何冻结计数（沿用既有回归断言），⛔ 不得新增永久豁免开关。 ⇒ **走了分支 A**（依据 AC2 的 `goalBranch=[]` 即 goal-branch 解析数 0）：`instrument-decay-check.ts` 的第三条子句由 `git branch --list 'goal/*'` 必须为空改为「窗口内每条 `merge-develop` 的 task 交给 `resolveTaskMergeTargetDetail`；有 task 解析为 `goal-branch` 却没有本组写入 ⇒ exit 1；零个 ⇒ exit 0」；注释写明解析链五环与「分支存在是必要非充分」；存储读不到（`tasks/`、`goals/`、git、任务记录 EACCES/EISDIR）⇒ exit 1。`reason` 未携带任何冻结计数，未新增任何开关（见 Evidence AC3）。

- [x] AC4（等价性：条件判据 = 单一解析函数）在 `plugin/test/instrument-decay-check.test.mjs` 里对同一组 fixture 同时调用条件命令与 `resolveTaskMergeTargetDetail`，逐条断言判定一致；覆盖至少 6 种 reason（`no-goal-ac` / `ac-unreadable` / `goal-unreadable` / `goal-not-active` / `not-branch-mode` / `branch-absent` / `goal-branch`），每条贴出 `{reason, conditionVerdict}`。任一 reason 两边不一致、或某 reason 无法构造 ⇒ 本条不通过。⛔ 不许用「条件只在 goal-branch 时 exit 1」这句散文替代逐条读数。 ⇒ **实读通过**：7 种 reason 各造一条 fixture，逐条断言 `resolveTaskMergeTargetDetail(...).reason` 等于期望值且条件命令 exit 与之同判；实测 `[{"reason":"no-goal-ac","conditionVerdict":"explained-absent"},{"reason":"not-branch-mode","conditionVerdict":"explained-absent"},{"reason":"goal-not-active","conditionVerdict":"explained-absent"},{"reason":"branch-absent","conditionVerdict":"explained-absent"},{"reason":"ac-unreadable","conditionVerdict":"explained-absent"},{"reason":"goal-unreadable","conditionVerdict":"explained-absent"},{"reason":"goal-branch","conditionVerdict":"unexplained-absent"}]`（见 Evidence AC4）。

- [x] AC5（生产载体正控制 + 读数不消失）改动后在**主检出**重跑 AC1 的检测器命令，断言 `catch-up-develop` 出现在 `adjudicated[]`、`condition.exitCode===0`、其 `count===112 ∧ lastWrite==="2026-10-29T23:56:43.503Z"`（⛔ 不得从读数里消失），且 `decayed[]` 不再含它。贴出运行时刻、`freshest`、`totalRecords`、该条 `adjudicated[]` 全文。若 AC3 走分支 B，则改为贴出修复后该 task 的 fan-in 落地产出的 `catch-up-develop` 生产记录（`ts` 晚于本次修复提交），断言 `count>112`。 ⇒ **实读通过（2026-12-21T06:20:31Z）**：`decayedCount=0`、`decayed=[]`、`ok:true`、`totalRecords=42993`、`freshest=2026-12-21T06:00:04.198Z`；`adjudicated[]` 中 `{"group":"catch-up-develop","kind":"conditional-on-input","state":"explained-absent","condition":{"exitCode":0},"count":112,"lastWrite":"2026-10-29T23:56:43.503Z"}`（全文见 Evidence AC5）。

- [x] AC6（负控制，三态）测试里构造并逐条贴出 exit 码与检测器读数的 group 归属：① 一条任务解析到 goal 分支且已有 `merge-develop` 记录、但没有 `catch-up-develop` ⇒ 条件 exit 1 且该组出现在 `decayed[]`、detail 匹配 `/condition command did not hold \(exit 1\)/`；② 同样的任务但 `tasks/` 或 `goals/` 不可读 / 解析链缺环 ⇒ exit 1（fail-closed，⛔ 不得与 exit 0 同值）；③ 一条任务解析到 goal 分支但**尚未开始 fan-in**（无 `merge-develop`）⇒ exit 0（存在 ≠ 已尝试）。 ⇒ **实读通过**：①条件 exit 1、stderr 点名 `goal-branch fan-in without its catch-up-develop write: task=gap-x`、检测器 `decayed[]=["catch-up-develop"]` 且 detail 匹配；②`tasks/` 不可读 exit 1、`goals/` 不可读 exit 1、任务记录存在但读不出（EISDIR）exit 1；③任务解析 goal-branch 但无 `merge-develop` ⇒ exit 0（见 Evidence AC6）。

- [x] AC7（回归）`bash scripts/test.sh --for-task gap-instrument-decay-catch-up-develop-condition-expired` 通过，`plugin/test/instrument-decay-check.test.mjs` 全绿；既有四条 catch-up-develop 断言（零 goal ref 正控制、任意 goal ref 负控制、窗口零落地负控制、reason 无冻结计数）如被改写，逐条写明旧断言为何不再正确；贴 scoped 静态检查与 tests/pass/fail 计数。 ⇒ **实读通过**：`SCOPED_EXIT=0`，`tests 105 / pass 105 / fail 0`，静态检查 8 条全 `PASS:`、0 条 `FAIL:`；四条旧断言逐条处置写在 Evidence AC7（其中「任意 goal ref ⇒ exit 1」正是本次修掉的缺陷编码，已改为「只有 ref ⇒ 仍 exit 0」＋「任务解析到 goal 分支且已开始 fan-in ⇒ exit 1」两臂）。

## DoD

- [x] AC1–AC7 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs` 与本任务文件（经 `task_write`）。 ⇒ `anti-drift-touches-check.ts --merge-target develop` = `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (3 glob(s))`，exit 0；任务分支提交 `a7f91a25a`。
- [x] **生产载体读数（不是 fixture 回显）**：AC5 的 `condition.exitCode===0`（或分支 B 的新写入记录）由主检出的 `.quay/fan-in-step-trace.jsonl` 实跑产生，贴出运行时刻与 `freshest`。 ⇒ 运行时刻 `2026-12-21T06:20:31Z`（`--root /data/home/yale/work/quay`，读主检出载体），`freshest=2026-12-21T06:00:04.198Z`、`totalRecords=42993`、`condition.exitCode=0`。
- [x] 明确写出本次走了分支 A 还是分支 B、依据是 AC2 的哪个数；若走 A，`reviewAfter` 必须是**未来日期**且距提交日 14–30 天（⛔ 不是永久豁免）；若走 B，不得改任何 `reviewAfter` 来掩盖。 ⇒ **分支 A**，依据 AC2 的 `goal-branch` 解析数 `0`（`goalBranch=[]`、其中已开始 fan-in 的 `0`）；`reviewAfter="2027-01-08T00:00:00.000Z"`，距提交日 2026-12-21 为 18 天（14–30 天区间内，过期即回到 `decayed[]`，非永久豁免）。
- [x] 负控制与正控制在同一次提交里都有可执行断言（fixture 侧 exit 1 + 生产侧 exit 0 / 新记录），且 `decayed[]` 的枚举清单在 Evidence 里全文贴出（⛔ 不写「已修复」这类布尔结论）。 ⇒ 同一提交 `a7f91a25a` 内：fixture 侧 ④ exit 1 / ⑥ 三种存储读不到 exit 1 / ⑤ exit 0，生产侧 AC5 `condition.exitCode=0`；改动前 `decayed[]=["catch-up-develop"]`、改动后 `decayed[]=[]` 两份清单全文见 Evidence AC1/AC5。

## Evidence

**分支 A 的判定依据（AC2）与改动落点（AC3）**。提交 `a7f91a25a`（task 分支 `task/gap-instrument-decay-catch-up-develop-condition-expired`，fork point develop `b1a53681f`）。改动两个文件：`plugin/scripts/instrument-decay-check.ts`（条件命令 + 裁定 reason/续期注释）、`plugin/test/instrument-decay-check.test.mjs`（臂与等价表）。条件命令现在 import **同一个** `resolveTaskMergeTargetDetail`（`new URL("./worker-driver.ts", import.meta.url)`，理由同 `CARRIER_RETENTION_MODULE_PATH`：`sh -c` 在载体 root 下执行，相对路径会去读调用方的树），⛔ 不重写 `goal_ac → AC → GOAL → ref` 任何一环。

### AC1 — 改动前的生产读数（主检出，HEAD `dc2a03933`，旧代码）

```
ok:false evaluated:true decayedCount:1 adjudicatedCount:9 totalRecords:42993 freshest=2026-12-21T06:00:04.198Z
decayed[] = [{"group":"catch-up-develop","kind":"rate-stopped","count":112,
              "lastWrite":"2026-10-29T23:56:43.503Z",
              "detail":"condition command did not hold (exit 1) — the declared cause is gone; the absence is unexplained"}]
```

条件命令直接重跑：`condition exit=1`，包装脚本 `OUTER_EXIT=0`（即条件本身 exit 1）。

### AC2 — 真实可达性枚举（2026-12-21T06:20:39Z，主检出）

```
{"tasksTotal":3685,"withGoalAc":592,
 "reasons":{"goal-not-active":478,"not-branch-mode":113,"no-goal-ac":1},
 "goalBranch":[],"goalBranchStartedFanIn":0}
```

① 3685（比 Proposal 的 3684 多 1：本任务文件已落盘）；② 592；③ 逐项：`goal-not-active=478`、`not-branch-mode=113`、`no-goal-ac=1`，`task-unreadable`/`ac-unreadable`/`goal-unreadable`/`branch-absent`/`goal-branch` 均 **0 条**（解析成功、不是读不懂）；④ `goalBranch=[]`，其中已开始 fan-in = 0。

### AC3 — 机制形状（分支 A）

旧条件第三子句：`git branch --list 'goal/*'` 必须为空。新条件（`plugin/scripts/instrument-decay-check.ts:551-`）：

1. 载体可读 ∧ 本组有历史写入（`last`），否则 exit 1（没有窗口就没有可解释的缺席）；
2. 窗口 = `last` 之后；窗口内 ≥1 条 `merge-develop`，否则 exit 1（空转真值不是测量，硬规则 4）；
3. 存储可读：`tasks/` 可列、`git rev-parse --git-dir` 成功，解析链需要时 `goals/` 可列，任务记录存在却读不出（非 ENOENT）⇒ exit 1（读不到 ≠ 零个候选，硬规则 3b/6）；
4. 窗口内每条 `merge-develop` 的 task 用 **`resolveTaskMergeTargetDetail`** 判定：有 task 解析为 `goal-branch` ⇒ 它必须也有 `catch-up-develop`（`ts` ≥ 它自己那条 `merge-develop`），否则 exit 1 并逐条点名；**零个这样的 task ⇒ exit 0**。

⛔ 未退回「分支存在即红」，⛔ 未改成「有分支即绿」，⛔ 无新增开关/永久豁免；`reason` 仍不携带冻结计数。

### AC4 — 等价表（7 种 reason 逐条同判）

`plugin/test/instrument-decay-check.test.mjs` 的 `AC4 — 条件命令 ≡ resolveTaskMergeTargetDetail`：

```
catch-up-develop AC4 equivalence: [{"reason":"no-goal-ac","conditionVerdict":"explained-absent"},
 {"reason":"not-branch-mode","conditionVerdict":"explained-absent"},
 {"reason":"goal-not-active","conditionVerdict":"explained-absent"},
 {"reason":"branch-absent","conditionVerdict":"explained-absent"},
 {"reason":"ac-unreadable","conditionVerdict":"explained-absent"},
 {"reason":"goal-unreadable","conditionVerdict":"explained-absent"},
 {"reason":"goal-branch","conditionVerdict":"unexplained-absent"}]
```

每行同时断言 `resolveTaskMergeTargetDetail("gap-cu", dir).reason === 期望 reason` 与 `条件命令 exit === (reason==="goal-branch" ? 1 : 0)`；任一 reason 造不出来或两边不一致即失败。

### AC5 — 改动后的生产读数（分支 A 的正控制）

运行时刻 `2026-12-21T06:20:31Z`，`--root /data/home/yale/work/quay`（读主检出 `.quay/fan-in-step-trace.jsonl`），检测器取自本任务分支的 worktree：

```
{"ok":true,"evaluated":true,"decayedCount":0,"adjudicatedCount":10,"totalRecords":42993,
 "freshest":"2026-12-21T06:00:04.198Z","decayed":[]}
adjudicated[] 中该条：
{"group":"catch-up-develop","kind":"conditional-on-input","state":"explained-absent",
 "condition":{"cmd":"node --no-warnings --experimental-strip-types --input-type=module -e '…resolveTaskMergeTargetDetail…'",
              "exitCode":0,"error":null},
 "count":112,"lastWrite":"2026-10-29T23:56:43.503Z","reviewAfter":"2027-01-08T00:00:00.000Z"}
```

⇒ 读数没有消失（count=112 / lastWrite 不变），`decayed[]` 不再含它。

### AC6 — 三个负控/三态臂（fixture，检测器读数归属）

| 臂 | 构造 | 条件 exit | 检测器归属 |
|---|---|---|---|
| ① | 任务解析到 goal 分支 + 已有 `merge-develop` + 无本组写入 | **1**（stderr `goal-branch fan-in without its catch-up-develop write: task=gap-x`） | `decayed[]=["catch-up-develop"]`，detail 匹配 `/condition command did not hold \(exit 1\)/` |
| ②a | 同上但 `tasks/` 被删（不可读） | **1** | —（不得与 exit 0 同值） |
| ②b | 同上但 `goals/` 被删（不可读） | **1** | — |
| ②c | 同上但 `tasks/gap-x.md` 是目录（存在却读不出） | **1** | — |
| ③ | 任务解析到 goal 分支但**无** `merge-develop`（尚未开始 fan-in） | **0** | 仍在 `adjudicated[]` |

### AC7 — 回归 + 四条旧断言的处置

`bash scripts/test.sh --for-task gap-instrument-decay-catch-up-develop-condition-expired --allow-thin` ⇒ `SCOPED_EXIT=0`；`ℹ tests 105 / pass 105 / fail 0 / cancelled 0 / skipped 0`；scoped 静态检查 8 条 `PASS:`、0 条 `FAIL:`（含 `delta bare-filename scan … no delta reference is in the dead set`、`no checked-in-tree writes … 0 inside the tree`）。

四条旧断言逐条处置：

1. **「零个 goal/* ref + 窗口内仍在落地 ⇒ exit 0」**：读数仍为 exit 0，但**归因不再正确**——exit 0 现在来自「窗口内任务都解析为 develop」，不是「没有 ref」。已改写为「窗口内落地的任务都解析为 develop ⇒ exit 0」，并额外断言解析函数的 reason（`task-unreadable`，因为该 fixture 的 task 文件不存在）。
2. **「出现任一 goal /* ref ⇒ exit 1」**：**这就是本任务修掉的缺陷编码**（分支存在是必要非充分的代理量）。已拆成两臂：③ 只有 `goal/GOAL-999` ref、没有任何任务指过去 ⇒ **仍 exit 0**（旧断言在此臂上是要报红的，正是假阳面）；④ 任务真解析到 goal 分支 + 已开始 fan-in + 无本组写入 ⇒ exit 1 且回到 `decayed[]`。
3. **「窗口内零次落地尝试（loop 死）⇒ exit 1」**：仍正确，原样保留。
4. **「reason 不带冻结计数」**：保留；但其中 `assert.match(decl.conditionCmd, /goal\/*/)` 已替换——新条件**不列举 ref**（最后一环由解析函数自己读），继续要求那个字面量等于要求保留被修掉的代理量。改为 `doesNotMatch(/branch","--list/)`（禁止旧代理量回归）+ `match(/resolveTaskMergeTargetDetail/)` + `match(/merge-develop/)` + `match(/tasks/)`，并断言 `reviewAfter="2027-01-08T00:00:00.000Z"`。

### 暗轴（ADR-007）

该轴仍暗,理由:archguard（L_D/L_G 仪器）在本 worker 会话不可用（ToolSearch 对 archguard 工具返回零结果），且本改动只替换一条常驻条件命令的谓词与对应测试（无新模块、无新增依赖边、无新循环），未取得 L_D/L_G 读数——不把「未读」写成「已读」。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-catch-up-develop-condition-expired.md