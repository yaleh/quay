---
id: gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind
title: AC-1069 自身判据在驱动器下不可执行（6/6 次 exit 2 sh 语法错误）且数据根读的是判据根那份陈旧副本：落成 shell
  可执行、读权威 store/ledger、三态可分的只读计量器，使 AC-1069 由「无法判读」转为「真实判读」
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1069
---
**type:** plan

## Proposal

两个机制缺陷，都不在「AC 文本写错了」，而在**判据怎么被执行、读的是谁的盘**。AC-1069 本身是一条诚实的量具；它从未被驱动器执行过一次。

以下三组是 **2026-12-26 立案时的历史读数**，保留原文作为改前对照，不是修后必须失败的未来要求；修后按 AC1 的真实三态判读。

**一、判据在驱动器下根本不可执行（2026-12-26 本任务实测复现）。** AC-1069 的 `criterion` 是一段**裸 JS 正文**（`const fs=require("fs"); …`），而 goal gate 经 `packages/quay/src/core/acceptance-runner.ts:322` 的 `spawnSync(shellCmd, { shell: true })` 用 `/bin/sh -c` 执行它。复现：`sh -c "$(从 goals/AC-1069 记录取 criterion 原文)"` ⇒ **exit 2**，首句 `sh: 1: Syntax error: "(" unexpected`。不是推演：`.quay/gate-events.jsonl` 里 `item_id=AC-1069` 的 **6 条事件全部**是 `"verdict":"fail"`、`"reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: \"(\" unexpected"`（2026-12-26T06:52:53.246Z 起，末条 07:44:39.808Z，`evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-927`，`payload.treeSha=9f12b2bf751eedb5ef0a8441db8bc1a64d1538c9`）。同一段正文用 `node` 直跑是 **exit 1**，首句 `UNMET: 5 of 5 exit-condition AC(s) not achieved by a real criterion run: not-in-scope:AC-1052:draft | … | not-in-scope:AC-1056:draft`。⇒ 量具是真量具，**执行面是坏的**：它在 exit 2 上停着，永远到不了自己的判读。

**二、判据读的是判据根那份陈旧副本（长度可证）。** 正文用 cwd-relative 的 `goals/` 与 `.quay/gate-events.jsonl`。驱动器的 `evaluationRoot` 是 `quay-worktrees/goal-GOAL-927`（goal 分支快照），2026-12-26 并排读数：那里 `goals/*.md` = **452**（主检出 **458**，**AC-1069 自己的记录都不在其中**）、ledger **295,278,347** 字节 / mtime **2026-12-25T10:41** / 末条事件 **2026-12-25T02:41:13Z**；主检出 ledger **302,760,634** 字节 / 末条 **2026-12-26T07:53:34Z**（且这份账本在飞：同分钟内已长到 302,787,348 ⇒ 上面这几个数只能当**当轮并排读数**，⛔ 不得写进判据当常量）。AC-1069 自己的 `activatedAt` = **2026-12-26T07:07:44.444Z**，**严格晚于判据根 ledger 的最后一条事件** ⇒ 「激活之后有 pass」这条要求在判据根上**结构上不可满足**：即便五条 exit-AC 全部 achieved、主 ledger 里确有 pass，判据根也永远读不到。今天两处恰好都给出同一句五条 `draft`（域内五条确实都是 draft），⇒ 这个缺陷现在是**潜伏**而不是可见的；它会在「权威 store 先翻、判据根后同步」的那一刻把绿读成红。

**三、窗口会把「有」读成「没有」（硬规则 3b 的镜像）。** 正文只读 ledger 末尾 `min(size, 8*1024*1024)` 字节。今天这 8MB 里仍有 21,356 条 goal 事件 / 19,131 条 goal pass（覆盖约 33 小时，起点约 2026-12-24T22:49），所以它今天能工作；但这是一个**无下界的窗口**：目标 pass 一旦滚出窗口，判据会把「存在但滚出窗口」读成 `no-criterion-pass`（exit 1），而它与「真的没有」**同形**。

本任务只做一件事：把 AC-1069 自己的判据落成一份**驱动器真能执行**、**读权威数据根**、**三态可分**、**只读**的计量器，并让它在 linked worktree（与本 Goal 判据根同构的形状）上产生一次**真实判读**。⛔ 不改 AC-1069 的 `expect`，⛔ 不改 GOAL-927 的退出条件，⛔ 不激活/不宣称任何 AC achieved（AC-1069 要 achieved 需要五条 exit-AC 各自 achieved，那是别处的活，不在本任务 DoD）。

<!-- dedup-ref --> 机制去重：`grep -rln '^goal_ac: *AC-1069' tasks/*.md` 命中 **0**；`task-granularity-advice.ts --touches scripts/analysis/goal927-exit-closure.mjs` 的 `peers` = **[]**。相关但不同机制，决策 **separate**（各修一处，互不覆盖）：`gap-goal927-branch-model-acceptance-carrier`（ready，`goal_ac` 为 null）实装的是**五臂量具本体**与批量激活，其 Touches 不含 `goals/AC-1069-*`、也不含本任务新脚本——它把 AC-1069 列进「待激活清单」不等于让 AC-1069 的**自身判据**可执行；`gap-goal927-activation-gate-criterion-root`（ready，`goal_ac: AC-1066`）改的是 `packages/quay/src/core/goal-store.ts` 激活闸的 cwd 推导，判据文本一字不动；`gap-ac1065-final-independent-audit-carrier`（ready）是终局独立审计，不写任何计量器。

## Plan

1. **先记红臂，后动刀**（⛔ 不先改后测）：把 Proposal 的三组历史读数连同命令与原始输出贴进落地记录——`sh -c` 的 exit 2 + 首句；`node` 直跑的 exit 1 全文；判据根与主检出的 store/ledger 三读数**并排**；ledger 里 AC-1069 那六条事件原文。保留改前事实，不把历史五条未达成或固定 exit 1 当成修后的预设结果。
2. **写计量器** `scripts/analysis/goal927-exit-closure.mjs`（只读、零新依赖、Node ≥20）：
   - **数据根不得硬编码宿主路径**：默认从现有公共机制或 cwd 的 `git rev-parse --path-format=absolute --git-common-dir` 推导权威 workspace 根（linked worktree 自动定位公共主检出）；推不出 ⇒ `exit 3` + `NOT-EVALUATED: …` 原文。`--store` / `--ledger` 两个 flag **只供明确测试注入的 fixture 臂**使用（驱动器无 flag 运行）。
   - **判读口径保留现文本的八种前缀与三态退出**（`missing:` / `wrong-goal:` / `not-in-scope:<id>:<status>` / `missing-activation-timestamp:` / `not-achieved:<id>:<status>` / `no-criterion-pass:` / `unbound-identity:` / `pass-predates-activation:`；exit 0 全部成立且逐条列 id/status/activatedAt/对应 pass 事件 id、timestamp、40-hex treeSha；exit 1 对已评估未满足者逐条命名且**每条带观测值**，不强制五条全部失败；exit 3 无法完整判定，独立 `NOT-EVALUATED`，不得冒充 fail/pass）。通过要求 pass.timestamp **严格大于** activatedAt，不接受相等。⛔ 不加第六臂、⛔ 不改语义、不按状态字面回显通过。
   - **窗口守恒（本任务的第二条正事）**：在同一真实采样点固定 store 读取窗口及 ledger 完整记录截止位置，保留可复核的采样身份；从该截止位置分块反向扫描，直到「每条具名 AC 都取到最近一条 pass」**或**「已扫范围对所需比较的全部 `activatedAt` 有显式覆盖证明」（此后缺席才为**已证**）。也可全量流式扫描；不得仅凭尾窗未命中断言不存在。覆盖不足或预算耗尽 ⇒ `exit 3 NOT-EVALUATED`，⛔ 不得退化成 `no-criterion-pass`。扫描预算由 record 的 `timeoutMs`（本记录 30000）剩余预算推导，⛔ 不写死秒数或字节上限。并排根读数与扫描使用同一采样点/截止，不伪造 snapshot，也不把并发 append 的差异误报为根不同。
   - **只读**：脚本内不得出现 `writeFile` / `appendFile` / `unlink` / `rename` / `mkdir` / `copyFile`（`grep -c` 取 0）。
3. **经 goal 写面改 AC-1069 的 criterion** 为单命令 `node scripts/analysis/goal927-exit-closure.mjs`（0 裸失败出口 ⇒ 应过 `evaluateCriterionAttribution` 的 shrink-only 检查），读回并贴；⛔ 不手改 `goals/*.md`、⛔ 不 `--force`、⛔ 不动 `expect`/`status`/`activatedAt`。
4. **落点**：GOAL-927 是 `branch: true`，验收机件的落点是 `goal/GOAL-927`（fan-in 落点由 `goal_ac` 决定）；脚本与测试按 `## Touches` 落地，且判据根的 `scripts/analysis/` 下必须能解析到它。
5. **写测试** `plugin/test/goal927-exit-closure-criterion.test.mjs`：`node:test` + `// @test-group engine`；fixture store/ledger 用 `fs.mkdtempSync` 独占临时目录（⛔ 不写共享 `.quay`、⛔ 不碰主 store）；覆盖三态 + 八前缀 + 两条负控制 + 只读。
6. **实跑一次真实判读并留痕**：在 linked worktree（任务 worktree 即可，它与判据根同构）用既有 gate 机件对 AC-1069 跑一次，从 canonical ledger 贴实际生成那行的 `id` / `verdict` / `reason` / `payload.treeSha` / `timestamp`，按实际 pass/fail/not-evaluated 记录，不预设 fail，不手写事件或 achieved。

## AC

- [ ] AC1｜判据可执行且按真实状态三态判读：修后 criterion 原文在 linked worktree 以驱动器同形 `/bin/sh -c '<criterion 原文>'` 真实执行。当前五条 exit-AC 若均 in-scope/achieved 且各有 timestamp **严格晚于** activatedAt 的 40-hex treeSha pass，则 **exit 0**，逐条列出五条 id、实测 status、激活时刻、对应 pass 事件 id/timestamp/treeSha；任何已评估未满足则 **exit 1**、`UNMET:` 具名原因与观测值，⛔ 不强制五条全部失败；不可完整判定则 **exit 3 NOT-EVALUATED**，不得当 fail/pass。并排保留改前同形命令 **exit 2** 与 `/bin/sh: 1: Syntax error: "(" unexpected` 对照。正负臂必须真实命令运行，不能按状态字面回显通过。
- [ ] AC2｜数据根是权威 store/ledger，不是 cwd：无 flag 从 linked worktree 执行时，脚本打印它解析到的数据根三项读数——`goals/*.md` 计数、ledger 字节数、ledger 末条事件时间戳——**与同轮从主检出取得的同名三项并排一致**，且与求值根那份副本**可区分**（贴两处读数与两处根的绝对路径）。并排比较采用同轮同一真实采样点的固定 store 读取窗口和 ledger 完整记录截止位置，打印采样/截止身份并在该截止上复算，避免并发 append 误差；⛔ 不伪造 snapshot，无法取得可比读数则标未评估而非声称一致。`grep -nE '/data/home/yale|/home/yale' scripts/analysis/goal927-exit-closure.mjs` 命中 **0**。推不出权威根时 ⇒ **exit 3** `NOT-EVALUATED`（贴该臂：例如在非 git 目录下执行）。
- [ ] AC3｜三态与八前缀逐臂（fixture 上实跑，每臂贴 exit code + 首句）：**exit 0** 正臂（五条 in-scope ∧ achieved ∧ 有 `activatedAt` ∧ 有严格晚于它的 40-hex `treeSha` pass）；**exit 1** 覆盖全部八种前缀、且每个前缀都出现至少一次并带观测值；**exit 3** 五个独立臂——store 缺失 / GOAL-927 无退出条件节 / 该节不含任何 `AC-<n>` / ledger 不可读 / ledger 无任何具名 pass。
- [ ] AC4｜替代路径必须被指名拒绝（负控制，可假）：(a) **直接改 store 冒充**——把某条 exit-AC 写成 `status: achieved` 而 ledger 无其激活后 pass ⇒ exit 1 且点名 `no-criterion-pass:<id>`（子任务 done / 分支合并**不进**这条判据）；(b) **陈旧 pass**——pass 早于该 AC 的 `activatedAt` ⇒ exit 1 `pass-predates-activation:<id>:<ts><<activatedAt>`，并另测 timestamp 恰等于 activatedAt 亦拒绝（通过必须严格大于）；(c) 同一 fixture 把全部条件补齐 ⇒ exit 0，证明 (a)(b) 不是恒红。
- [ ] AC5｜只读：判据执行前后 `git for-each-ref` 与 `git status --porcelain` **逐字节相同**（`cmp -s` 两对文件，贴 exit code = 0），且前后 `sha256sum` 并列；判据未写任何 store 记录、ref、ledger 行或文件。
- [ ] AC6｜窗口不得静默丢证：贴**二臂对照**——(i) 人为令读取窗口起点晚于待查 `activatedAt`（fixture 控制窗口，或 `--window-bytes` 测试 flag）⇒ **exit 3 `NOT-EVALUATED`**，**不是** exit 1 `no-criterion-pass`；(ii) 同一 fixture 放开窗口 ⇒ 同一点得到真实判读（exit 0 或 exit 1 带具体前缀）。全量流式扫描或显式覆盖证明都可，扫描截止与 AC2 使用同一采样点；覆盖不足不得把无证当 fail。并贴主 ledger 当轮字节数作为「尾窗无下界会丢证」的规模依据（2026-12-26 读数 302,760,634 字节、8MB 尾窗仅覆盖约 33 小时）。
- [ ] AC7｜真实判读落痕：用既有 gate 机件在 linked worktree 对 AC-1069 实跑一次，从 canonical `.quay/gate-events.jsonl` 读回实际新增的 `gate=goal`、`item_id=AC-1069` 事件，`payload.treeSha` 匹配 `^[0-9a-f]{40}$` 且绑定实际 evaluation tree，`payload.reason` **不含 `Syntax error`**；实际 `pass` / `fail` / `not-evaluated` 按事实记录，不预设 fail。贴该行 `id` / `verdict` / `reason` / `timestamp` / `payload.treeSha` 原文；事件必须由既有 gate 实际生成，⛔ 不手写 ledger，不手改 achieved，不以未评估充当判读通过。
- [ ] AC8｜未越界：`git diff --name-only goal/GOAL-927...HEAD` 只含本任务 `## Touches` 的路径；`git diff -U0 goals/` 只有 **AC-1069 一条记录**、只有 `criterion`（及写面自带的 `updatedAt`/statusLog）变化（`git diff --name-only goals/ | wc -l` = 1）；`grep -c 'expect' <(git diff goals/)` 的 expect 行数为 **0**；⛔ 未改任何退出条件、⛔ 未改其他 AC 记录。
- [ ] AC9｜计量器自身测试可绿且可假：`node --experimental-strip-types --no-warnings --test plugin/test/goal927-exit-closure-criterion.test.mjs` exit 0 且 `fail 0`；并贴一个**变异臂**（把「pass 必须晚于 activatedAt」这条判断改坏后该测试转红）的 exit code，证明测试不是恒绿。

## DoD

- **真实落地 = 判据从「驱动器读不了」变成「驱动器读得出、且读的是权威账本」**：修后 criterion 是一条 shell 可执行命令，在 linked worktree 实跑并按 AC1 的真实三态判读：条件全满足 exit 0 并列五条 AC 与对应 pass 身份，已评估未满足 exit 1 UNMET 具名，不可完整判定 exit 3 NOT-EVALUATED 不冒充 fail/pass；不强制五条全部失败。canonical ledger 中 AC-1069 的新事件由既有 gate 真实生成，`reason` 不含 `Syntax error`、`payload.treeSha` 是实际 evaluation tree 的 40-hex。这不是「测试存在」，也不是「AC 文本改了」；未评估不能替代已完成真实判读。
- **数据根是权威的、且可证不是副本**：同轮同一真实采样点/固定截止的 store/ledger 三项读数与主检出一致、与求值根副本可区分；根推导无硬编码宿主路径；推不出即 exit 3。
- **三态与替代路径都被实测钉住**：exit 0 / exit 1（八前缀各带观测值）/ exit 3（五类）齐备；「直接改 store 冒充 achieved」与「陈旧 pass」两条负控制各自被**指名**拒绝，且补齐后同 fixture 转绿 ⇒ 不是恒红；严格 timestamp > activatedAt、窗口覆盖不足 exit 3 的约束不变。
- **只读有逐字节证据**：`git for-each-ref` / `git status --porcelain` 前后 `cmp -s` 相同。
- ⛔ 不以 fixture 绿冒充真实判读（真实读数在 AC1/AC7）；⛔ 不在本任务宣称 AC-1069 或任何 AC achieved / 激活任何 AC；⛔ 不改 `expect`、不改 GOAL-927 退出条件、不改 AC-1052..AC-1056 记录。

## Touches

- scripts/analysis/goal927-exit-closure.mjs (new)
- plugin/test/goal927-exit-closure-criterion.test.mjs (new)
- goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md
- tasks/gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind.md

## Needs-Human

**执行 2026-12-26T07:57:37.746Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC1｜判据可执行（⛔ 不再是 shell 语法错误）：改后的 criterion 原文在 linked worktree 里以驱动器同形执行（`sh -c '<criterion 原文>'`）⇒ **exit 1**（不是 2、不是 3），stderr 首句以 `UNMET:` 开头，且**五条 exit-AC 逐条具名**（每条带 `not-in-scope:` 或 `not-achieved:` 前缀**与当轮观测状态**——⛔ 不把今天的 `draft` 写成断言，AC-1066 落地后它会合法地变成 `active`）。并排贴改前同形命令的 **exit 2 + `Syntax error: "(" unexpected`**（本任务已复现）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Human-authorized revision — 2026-12-27

用户本会话明确授权修订验收契约：旧的 fixed-fail（固定 exit 1、五条必须未达成）已过时，改为依据真实 canonical store/ledger 的三态验收；改前 shell error 对照、权威 root、ledger coverage、严格 pass.timestamp > activatedAt、真实正负控全部保留。上方 Proposal 的 2026-12-26 读数与 Needs-Human 原文均是历史记录，不是未来固定失败要求。本次未勾任何 AC，未改 AC-1069 expect 或 GOAL-927 退出条件；实际 criterion 实现仍由本任务完成。当前 needs-human 所需的人类契约决策已由本次授权解决，但不表示实现/验收已完成；本次保持 needs-human，恢复由后续独立 CAS 状态动作处理。

## Blocker

**2026-12-27T05:55:52.561Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=ready (not done)
- run_id：wk-prod-anchor
- session_id：7e6154f7-5831-48ca-ab72-33bdf43268f9
