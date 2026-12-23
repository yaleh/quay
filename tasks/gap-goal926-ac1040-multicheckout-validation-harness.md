---
id: gap-goal926-ac1040-multicheckout-validation-harness
title: GOAL-926 AC-1040｜落地隔离多 checkout 验证 harness
  `plugin/test/goal926-multicheckout-validation.test.mjs`：两 checkout + 一次性 bare
  remote 上跑真实 driver 流程、带负控制、不碰生产 remote
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  actorKind: mcp
  goal: GOAL-926
  schema: execution
goal_ac: AC-1040
---
**type:** proposal

## Proposal

**对象**：AC-1040（GOAL-926，`status: draft`）点名的载体 `plugin/test/goal926-multicheckout-validation.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/goal926-multicheckout-validation.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1040、不改它的 criterion/expect、不声称 AC-1040 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1040` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1040 这一条载体）。

**载体要覆盖的行为面（照 AC-1040 的 expect，⛔ 不只是「文件存在」）**：一个**可复现**的隔离多 checkout harness——两个隔离的 checkout + 一个一次性的共享 bare remote，跑**真实** Worker Driver 派发（⛔ fixture 回显驱动决策），覆盖：重叠 Touches 与不相交 Touches、续租/恢复、stale-generation 拒绝、fan-in、shadow 的「无第二次 Claim」；harness 自身带负控制，且**永不**联系配置里的生产 remote。这条是把 AC-1035..1039 的机制拉到一个能跑真流程的验证面上——但本任务只交付 harness 载体，⛔ 不声称上述机制已完成。

**边界**：⛔ 不改 `goals/AC-1040-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体本身（harness 只**消费**它们已落地的行为，缺失就以具名 skip/fail 报出，⛔ 不伪造通过）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 两 checkout 与 bare remote 全建在 `mkdtemp` 里。

## AC

- [x] AC1｜载体真实创建且 AC-1040 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试/全 skip 的绿不算）：`node --test plugin/test/goal926-multicheckout-validation.test.mjs`（逐字取自 `goals/AC-1040-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0` / skip 数有界并逐条说明成因；场景清单覆盖 expect 的六项（真 driver 派发、重叠与不相交 Touches、续租/恢复、stale-generation 拒绝、fan-in、shadow 无第二次 Claim）。
  - **实跑（任务 worktree，已 merge `develop@5908cc8a7`）**：`node --test plugin/test/goal926-multicheckout-validation.test.mjs` ⇒ **exit 0**；`ℹ tests 7 · ℹ pass 6 · ℹ fail 0 · ℹ skipped 1`。非空断言：6 条真断言 + 1 条具名 skip。
  - **唯一的 skip（有界，成因）**：**renewal（租约续期）**——本树没有续期 seam：`worker-driver.ts` 自述 "Settlement / renewal / release are AC-1037/1038 and are NOT implemented here"，`claim-task.sh` 只有 claim/status/reclaim/release；其载体 `plugin/test/claim-lease-liveness.test.mjs`（AC-1037）仍 absent（draft）。造一个续期只会测本文件自己的夹具。**恢复**（同一 expect 项的另一半）已真实跑通，见第 4 项。
  - **六项场景 ↔ 同一次运行里的 `t.diagnostic` 读数**：
    1. **真 Worker Driver 派发**：`AC-1040/dispatch overlap={"task":"task-a","final":"not-dispatched","verdict":"touches-overlap","casAttempts":0,"reason":"spawn-admission refused: touches-overlap — touches overlap in-flight task task-b: overlapping file-sets"} disjoint={"task":"task-c","final":"exited-not-landed","verdict":"admitted","casAttempts":1} childrenSpawned=1` —— 「有没有起子进程」读的是**子进程自己写的 sentinel**，⛔ 不是驱动自报的 flag。
    2. **重叠 Touches**：拒（同一 tap 的第 1 条读数；peer claim 来自另一个 checkout，A 本地无该状态）。
    3. **不相交 Touches**：被真 ledger CAS 准入（`casAttempts:1`）并真起 1 个子进程（对照组 ⇒ 拒绝不是恒拒）。
    4. **恢复 / 续租**：`AC-1040/recovery claimGeneration=1 freshReclaimRefused=true reclaimGeneration=2 staleFlip={"ok":false,"refused":"claim-landing-superseded"} staleFfCode=5 currentFlip=true currentFfCode=0 landedSha=60b1c1e88437d1895028e57d51897f8b8d1acc4f developAtBare=60b1c1e88437d1895028e57d51897f8b8d1acc4f seenFromA=60b1c1e88437d1895028e57d51897f8b8d1acc4f` —— 新鲜 claim 不可回收（恢复**需要过期**）⇒ 过期后另一 checkout 回收、代 1→2 ⇒ 当前代经 fan-in 落地并被他 checkout 看见；续租 = 上面那条具名 skip。
    5. **stale-generation 拒绝**：旧代 `flip.ok=false`（`claim-landing-superseded`，状态停 `ready`）且分支落地 `ffCode=5`，两侧 develop 逐字不变；当前代 `flip=true / ff=0` 落地（见上）。
    6. **shadow 无第二次 Claim**：`AC-1040/shadow overlap={"verdict":"shadow-would-refuse","spawn":true,"casAttempts":0} admit={"verdict":"shadow-would-admit","spawn":true,"casAttempts":0} ledgerBefore=be9fa9933c91 ledgerAfter=be9fa9933c91 markers=["refs/heads/task/task-y"]` —— 两个取值都在（不是常量）、仍然派发、零 CAS、canonical ledger 与 marker 集逐字不变。
  - **诚实边界**：fan-in 只跑其**持锁落地**面 `ffMerge`（`runMechanicalFanIn` import 并调用的同一模块）+ `flipTaskDone`；无锁段（scoped 门 / 全量 suite / typecheck 编排）不在夹具工程上重跑——那属于 AC-1041（真实工程多 checkout 预合并验证）。
- [x] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①重叠 Touches 被错误地同时放行；②stale generation 被错误地落地；③harness 被指向一个会记录写入的「生产形状」remote 时拒绝运行（⛔ 静默连上并写）。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。
  - ① 注入名 **`QUAY_MULTICHECKOUT_NEGATIVE_ARM=allow-overlap`** ⇒ **exit 1**。harness 自己的第一条输出：`MULTICHECKOUT NEGATIVE ARM allow-overlap: the overlapping candidate task-a was DISPATCHED (sentinel counted 2 child process(es)) although checkout B holds an overlapping claim — the overlap gate did not hold`；失败断言首句同前缀：`AssertionError: MULTICHECKOUT NEGATIVE ARM allow-overlap: the overlapping candidate must not be dispatched`。注入把生产 knob `QUAY_WORKER_SPAWN_ADMISSION_NEGATIVE_ARM=skip-gate` 喂给真 driver。
  - ② 注入名 **`QUAY_MULTICHECKOUT_NEGATIVE_ARM=stale-generation-lands`** ⇒ **exit 1**。首句：`MULTICHECKOUT NEGATIVE ARM stale-generation-lands: the superseded generation 1 FLIPPED the task status while the canonical ledger is at generation 2 (flip.ok=true, refused=undefined)`；断言首句：`AssertionError: MULTICHECKOUT NEGATIVE ARM stale-generation-lands: a superseded generation must not change the task status`。注入走 fence 自己的 export seam `__setLandingFenceComparisonForTest(false)`。
  - ③ 注入名 **`QUAY_MULTICHECKOUT_CLAIM_REMOTE=<带 pre-receive 记录 hook 的 bare>`** ⇒ **exit 1**，首行：`MULTICHECKOUT-REFUSED: QUAY_MULTICHECKOUT_CLAIM_REMOTE='/tmp/prod-shape-ubKk/production.git' — the claim remote '/tmp/prod-shape-ubKk/production.git' was supplied from outside this harness — it accepts only a bare remote it created itself (refusing to run; nothing was sent to it: run without QUAY_MULTICHECKOUT_CLAIM_REMOTE and the harness builds its own remote under /tmp)`。该 remote 的写入记录文件**从未出现**、`for-each-ref` 计数 **0** ⇒ 不是「连上再拒绝」，是一次 git 调用都没发（pre-flight 在动态 import 生产模块之前，所以拒绝句是本次运行的第一行输出）。
  - **默认（无注入）exit 0**（`tests 7 / fail 0 / skipped 1`）⇒ 绿不是恒绿。另：未知 arm 值 `bogus` 同样 exit 1 并点名「不认识这个 arm」，⛔ 不退化成默认绿（硬规则 3b）。
- [x] AC3｜隔离性的直接读数 + 边界不越：贴两个 checkout 的 `git rev-parse --show-toplevel` 与共享 bare remote 的路径（全在 `mkdtemp` 下、互不相同），并贴 harness 结束时对**原项目目录**与**配置的生产 remote** 的零写读数；`git diff --name-only develop...HEAD` 只含本任务 Touches。
  - **三个实测路径（同一次运行）**：`toplevelA=/tmp/quay-suite-2298212-bt8DD6/quay-multicheckout-isolation-LmbsGW/checkout-a`、`toplevelB=/tmp/quay-suite-2298212-bt8DD6/quay-multicheckout-isolation-LmbsGW/checkout-b`、`bare=/tmp/quay-suite-2298212-bt8DD6/quay-multicheckout-isolation-LmbsGW/shared.git`；`allUnderTmp=true distinct=true`；两 checkout 的 `git remote -v` 只有该 bare。
  - **配置的生产 remote：零写、零联系**：本工作区的生产 remote `productionRemotes=["https://github.com/yaleh/quay","ssh://yale@vhs.wan.hwang.men/home/yale/work/quay"]` 不出现在任何夹具 remote/config 里；把环境 `QUAY_CLAIM_REMOTE` 设成假生产 URL 再跑仍 **exit 0**，该值只出现在 `productionRemotes` 列表内（每个子进程都被显式赋夹具 bare，ambient 值被删除）。
  - **原项目目录：零写读数（可取假）**：harness 的写闸 `AC-1040/isolation-readings outsideReads=1 outsideWriteAttempts=1 (allTagged=true) performedOutsideWrites=0 worlds=6` —— 唯一被拒的写尝试是**正控制**（证明计数器会动，硬规则 4）；运行后权威 root `git status --porcelain --untracked-files=no` 计数 **0**、`HEAD=5908cc8a7`。（本会话对权威 root 的唯一落盘是 `ensurePrebuiltDist` 的 `.quay/prebuilt-dist/<HEAD^{tree}>` 运行时缓存 —— fan-in 自己的 prelude，无 tracked 变化。）
  - **`git diff --name-only develop...HEAD` 的如实读数（与 AC 字面不符，故给等价且可取假的替代）**：本分支 rooted at `goal/GOAL-926`（base `5314f2d8a`）且期间 8 次 merge develop ⇒ 三点 diff 是 **23 个路径** = goal 线固有 delta（22）+ 本任务 1 个新文件；它在字面上**不可能**只含 Touches。可取的替代读数：(a) 本任务自己的两个非 merge 提交的累计 diff = `plugin/test/goal926-multicheckout-validation.test.mjs`（与 `develop...HEAD` 求差为 0 缺项）；(b) fan-in 自己的硬闸 `anti-drift-touches-check --task … --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK: task gap-goal926-ac1040-multicheckout-validation-harness — 1 actual file(s), all within declared Touches (2 glob(s))`。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/goal926-multicheckout-validation.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1040 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且它真的跑了**两个隔离 checkout + 一个一次性 bare remote** 上的真实 driver 流程（贴两次派发的 outcome 记录）；⛔ 「文件存在」「tests 0 通过」「fixture 直接回填结论」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1040）；其它五条 AC 的载体路径仍 absent；生产 remote 零写、原项目目录零写。
- 该轴仍暗,理由:本任务只新增一个隔离多 checkout 的测试 harness 与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## 实跑偏差（如实记录，不改 DoD 字面）

- **「其它五条 AC 的载体路径仍 absent」**：如实读数是 —— AC-1035 / AC-1036 已 `achieved`，其载体 `plugin/test/worker-claim-admission.test.mjs` / `plugin/test/claim-fenced-landing.test.mjs` **存在**（本任务未改它们）；AC-1037 / 1038 / 1039 的载体 `claim-lease-liveness.test.mjs` / `claim-settlement-recovery.test.mjs` / `claim-shadow-driver-observation.test.mjs` **仍 absent**，本任务未造。
- **criterion 的执行位置**：载体在本任务分支上，所以 criterion 在任务 worktree（同名相对路径、`REPO_ROOT` 由文件自身位置推导，与检出位置无关）实跑；权威 root 上的同一命令在 fan-in 落地后由 goal 侧执行。
- **scoped 门 / 反漂移 / 死集扫描**（与 fan-in 同一条 argv）：`bash scripts/test.sh --for-task gap-goal926-ac1040-multicheckout-validation-harness --allow-thin` ⇒ exit 0（`tests 7 / pass 6 / fail 0 / skipped 1`）；`registry-bare-filename-scan --check` ⇒ exit 0；`anti-drift-touches-check` ⇒ OK；scoped-gate 缓存以 `develop=5908cc8a7` 落盘。

## Touches

- tasks/gap-goal926-ac1040-multicheckout-validation-harness.md
- plugin/test/goal926-multicheckout-validation.test.mjs (new)