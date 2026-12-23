---
id: gap-goal926-ac1039-shadow-decision-observation
title: GOAL-926 AC-1039｜落地 shadow 决策观察载体
  `plugin/test/claim-shadow-driver-observation.test.mjs`：两侧真实对照、有界计数、零 Claim
  写、不改选择不阻塞 spawn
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
goal_ac: AC-1039
---
**type:** proposal

## Proposal

**对象**：AC-1039（GOAL-926，`status: draft`）点名的载体 `plugin/test/claim-shadow-driver-observation.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/claim-shadow-driver-observation.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1039、不改它的 criterion/expect、不声称 AC-1039 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1039` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1039 这一条载体）。

**载体要覆盖的行为面（照 AC-1039 的 expect，⛔ 不只是「文件存在」）**：①shadow observer 把**真实 dispatch 决策**与**Claim 支撑的决策**逐次对照（两侧都从生产路径取数，⛔ 一侧用常量回填）；②记录**有界且有用**的对照计数/证据（有上界、可读、不是无界日志）；③观察本身**零 Claim 写**——不 Claim、不 reclaim、不 release、不产生第二次 Claim；④观察**不能改变选择，也不能阻塞 spawn**（这条要有一条能打红的臂：即便 observer 抛错/挂起，dispatch 也必须按原决策继续）。

**边界**：⛔ 不改 `goals/AC-1039-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体；⛔ 不把 observer 接进任何生产写路径（它是只读观察面）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 所有 ledger 与 bare remote 建在 `mkdtemp` 里。

## AC

- [x] AC1｜载体真实创建且 AC-1039 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试的绿不算）：`node --test plugin/test/claim-shadow-driver-observation.test.mjs`（逐字取自 `goals/AC-1039-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0`；测试名逐条覆盖 expect 的四个行为面（两侧对照、有界计数器、零 Claim 写/无第二次 Claim、不改变选择且不阻塞 spawn）。 — 读数（任务 worktree 内，merge develop 之后跑，criterion 逐字取自 `goals/AC-1039-*.md` 的 `criterion:` 行；该文件即 fan-in 快进到权威 root 的同一字节内容）：`node --no-warnings --experimental-strip-types --test plugin/test/claim-shadow-driver-observation.test.mjs` ⇒ **exit 0**，`tests 6 / pass 6 / fail 0 / cancelled 0 / skipped 0 / todo 0`，`duration_ms 1893.59`。同一命令经 scoped 门（`bash scripts/test.sh --for-task gap-goal926-ac1039-shadow-decision-observation --allow-thin`）真实选中（`+ plugin/test/claim-shadow-driver-observation.test.mjs`）并复现 `tests 6 / pass 6 / fail 0`，门 exit 0。六条测试名逐面覆盖：`AC-1039/a …compares the REAL Worker Driver dispatch decision with the Claim-backed decision — both sides are production decisions and both move with the world`、`AC-1039/b …BOUNDED and useful — a capacity-limited record set with complete, coherent counters, and a durable evidence carrier`、`AC-1039/c …ZERO Claim write/reclaim/release and no second Claim — ledger bytes, ref and entry set unchanged, zero CAS attempts`、`AC-1039/d1 …cannot ALTER SELECTION — the spawn consumes the decision made BEFORE observation…`、`AC-1039/d2 …cannot BLOCK SPAWN — a never-settling or throwing observer leaves the spawn immediate…`、`AC-1039/e INVENTORY the observer is not wired into the Worker Driver decision path…`。两侧都取自**生产决策机**、非重实现：dispatch 侧 = `readyPoolCheck`（生产 source）→ `shuffle` → `applyTaskFilters`（driver-filters 的可组合谓词 + 生产 trace：`notInFlight` / `touchesDisjointOrAged` 的 `blocker`/`overlapFiles`）→ `runSelectorWorker`（生产 selector runner + `parseSelectorOutput`）；claim 侧 = `decodeLedger` → `splitLedgerByLiveness`（真实 marker refs）→ `snapshotRevision` → `decideSnapshotOnly`（内部调生产 `decideClaim`）。读数：`quiet(ready=5,disagree=0) live-peer(ready=5,filtered=3,disagree=0) claim-only-divergence(live=2,stale=1,disagree=3)`，`divergent=obs-alpha|obs-claimed|obs-gamma` —— 第三世界是真实分叉（driver 无在飞 worker，但 ledger 有两个 LIVE entry：`obs-claimed`/`obs-holder`；`obs-peer` 是 STALE（无 marker、旧 `admittedAt`）且**确实被忽略**，故 `obs-beta` 仍 `claimable`）；两侧都随世界移动（`obs-beta` 的 claim verdict 在 live-peer=`touches-overlap`、在 claim-only-divergence=`claimable`；`obs-peer` 的 dispatch eligible 在 quiet=true、在 live-peer=false）。
- [x] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①observer 对两侧之一用了常量回填（对照变成回声）；②observer 在观察到差异后改写了选择结果；③observer 抛错/超时把 spawn 阻塞了。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。 — 逐臂读数（每条均 **exit 1**，注入经 `QUAY_AC1039_ARM=<arm> node --test plugin/test/claim-shadow-driver-observation.test.mjs`，merge develop 之后跑）：① `constant-backfill`（claim 侧回填常量 ⇒ 对照不再随世界移动）⇒ exit 1，`tests 6 / pass 5 / fail 1`，红在 **AC-1039/a**，首句 `AssertionError [ERR_ASSERTION]: the Claim side must move with the world — a constant Claim side turns the two-sided comparison into an echo`；② `rewrites-selection`（normal dispatch 路径把首个 disagreement 折回 spawn target）⇒ exit 1，`tests 6 / pass 5 / fail 1`，红在 **AC-1039/d1**，首句 `AssertionError [ERR_ASSERTION]: the observation must NOT alter the selection after seeing a disagreement`；③ `blocks-spawn`（dispatch 路径 await observer ⇒ 永不 settle 的 observation 永久阻塞 spawn）⇒ exit 1，`tests 6 / pass 5 / fail 1`，红在 **AC-1039/d2**，首句 `AssertionError [ERR_ASSERTION]: the observation blocked the spawn for >500ms — the dispatch path must not await the observer`。三条**互相独立**（各自只替换一个具名缺陷，且各自只打红一个互不相同的测试：a / d1 / d2；未知 arm 值在模块加载期被拒，⛔ 不静默走绿路）。默认（无该 env）同一命令 **exit 0 / 6 pass / 0 fail** ⇒ 绿不是恒绿。
- [x] AC3｜零 Claim 写的直接读数 + 边界不越：贴 fixture ledger 在观察前后**逐字相同**的读数（同一条 `ledger.json` 的内容 hash 前后相等）与「第二次 Claim 计数 = 0」；`git diff --name-only develop...HEAD` 只含本任务 Touches；⛔ 不把 observer 接进 `plugin/scripts/worker-driver.ts` 的决策路径（只做只读观察）。 — ① **零写读数**（AC-1039/c，fixture bare remote 全部在 `mkdtemp` 内）：观察前后同一 `refs/heads/quay/claim-ledger` ⇒ `ref=27f89d188c25…` 相等、`ledger.json` 内容 `sha256=6e5e9efc4023ecab…` 相等、`entries 3->3` 相等、per-candidate entry 计数逐 id 不变（未被 Claim 的 `obs-alpha`/`obs-beta`/`obs-gamma` 前后均为 **0**）、`secondClaim=0`、无重复 id。生产代价计数器：每个 decision `policy=snapshot-only`、`snapshotReads=1`、`expansions>0`（真评估了 Touches）、**`casAttempts` 合计 = 0**（唯一可写的 admission CAS 从未被调用）。观察期 PATH `git` shim 审计：`gitReads=32 / gitWrites=0 / violations=0`，并附**正控制**（同一 shim 对 `git update-ref refs/heads/task/…` 返回 **97** 且落 violation 行、对 `git cat-file -t refs/heads/quay/claim-ledger` 返回 0/`commit`）⇒ 守卫非空转。② **边界读数（如实说明读法）**：`anti-drift-touches-check.ts --task … --worktree <wt> --merge-target goal/GOAL-926` ⇒ `BASELINE: merge target 'goal/GOAL-926' is a goal line behind the landing baseline 'develop' … judging task …'s own commits (two-line base)` + **`ANTI-DRIFT OK: … 1 actual file(s), all within declared Touches (2 glob(s))`**（exit 0）。本任务自己的实现提交 `9b97f7898` 的文件集逐字只有 `plugin/test/claim-shadow-driver-observation.test.mjs`（`git show --name-only`）；对它做 `git diff --stat 9b97f7898^ 9b97f7898 -- plugin/scripts/ goals/` = **0**（决策路径与 `goals/` 零改动，⛔ 未激活 AC-1039）；merge develop 只带入 develop 侧 2 个 `tasks/*.md` 状态文件（非本任务写入）。⚠️ `git diff --name-only develop...HEAD` 现读 **25** 个文件——那是 goal 线相对 develop 的既有分叉（其它 lane 的提交，含 goals/packages/plugin），**不是**本任务写入；持久判据是驱动 fan-in 用的 `anti-drift` two-line base 那条（1 file / within Touches）。③ **observer 未接进 driver**：`plugin/scripts/worker-driver.ts` 在 `codeOnlyText`（按位置去注释/字符串，硬规则 2）上对 `claim-shadow-driver-observation|createShadowObserver|shadowObserver|observeShadow|shadowObservation` 的命中 = **0**，同一次扫描的正控制在同一文本上命中 `applyTaskFilters(` / `readyPoolCheck(` / `spawnSelected`（证明谓词有效；AC-1039/e）。④ 其它五条 AC 载体**本任务零改动**（`git show --name-only 9b97f7898` 不含它们）：今日实测状态——AC-1035 `plugin/test/worker-claim-admission.test.mjs` 与 AC-1036 `plugin/test/claim-fenced-landing.test.mjs` 已在 develop（各自 lane 落地）；AC-1037 `plugin/test/claim-lease-liveness.test.mjs` 只在 goal 线、develop 尚 absent；AC-1038 `plugin/test/claim-settlement-recovery.test.mjs` 与 AC-1040 `plugin/test/goal926-multicheckout-validation.test.mjs` 在 develop/worktree 均 absent。⚠️ 如实指出：DoD 里「其它五条 AC 的载体路径仍 absent」这一句在 AC-1035/1036 上已因**它们自己的 lane**落地而不成立（作者的过期前提），本任务的边界判据（零改动那五条路径）成立，⛔ 本任务不声称任何其它 AC 的状态。scoped-gate 缓存按 `develop=c8773e9a14823ff6baddbc8bb1119968a03adf5c` 落盘。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/claim-shadow-driver-observation.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1039 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且四个行为面各至少一条具名断言；⛔ 「文件存在」「tests 0 通过」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1039）；其它五条 AC 的载体路径仍 absent；生产 remote 零写；ledger 前后 hash 相等。
- 该轴仍暗,理由:本任务只新增一个只读观察载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1039-shadow-decision-observation.md
- plugin/test/claim-shadow-driver-observation.test.mjs (new)