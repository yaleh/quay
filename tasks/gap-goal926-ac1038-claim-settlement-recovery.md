---
id: gap-goal926-ac1038-claim-settlement-recovery
title: GOAL-926 AC-1038｜落地结算与崩溃恢复载体
  `plugin/test/claim-settlement-recovery.test.mjs`：精确 identity 结算、幂等恢复、owner
  围栏、不得移除更新 generation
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
goal_ac: AC-1038
---
**type:** proposal

## Proposal

**对象**：AC-1038（GOAL-926，`status: draft`）点名的载体 `plugin/test/claim-settlement-recovery.test.mjs` 今日在权威 root 上 **absent**，而该 AC 的 criterion 正是 `node --test plugin/test/claim-settlement-recovery.test.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 不激活 AC-1038、不改它的 criterion/expect、不声称 AC-1038 已完成。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1。本任务以 `goal_ac: AC-1038` 精确承接这一条，让该判据的 `carried` 臂对它成立；**承接 ≠ 完成**（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`，本任务只负责 AC-1038 这一条载体）。

**载体要覆盖的行为面（照 AC-1038 的 expect，⛔ 不只是「文件存在」）**：①terminal worker outcome 结算/释放的是它**自己那次** Claim identity（恰好那条 token+generation，⛔ 不是「随便释放一条」）；②崩溃恢复幂等（同一崩溃事件重放两次收效一次）；③恢复被 owner 围栏（旧 owner 不能结算新 generation）；④delayed / duplicate 事件下安全（晚到/重复的终态事件不得抹掉**更新的** generation）；⑤不能移除更新的 generation —— 这条要有一条能打红的臂。

**边界**：⛔ 不改 `goals/AC-1038-*.md`（不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体（AC-1035 spawn 前 admission 闸、AC-1036 landing fence、AC-1037 续租/liveness 各属独立 lane）；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push —— 所有 ledger 与 bare remote 建在 `mkdtemp` 里。

## AC

- [x] AC1｜载体真实创建且 AC-1038 的 criterion 在权威 root 上 exit 0（非空断言，⛔ 零测试的绿不算）：`node --test plugin/test/claim-settlement-recovery.test.mjs`（逐字取自 `goals/AC-1038-*.md` 的 `criterion:` 行）exit 0，且 `tests > 0` / `fail === 0`；测试名逐条覆盖 expect 的五个行为面（精确 identity 结算、幂等崩溃恢复、owner 围栏、 delayed/duplicate 事件、不得移除更新 generation）。 — 读数（本任务 worktree 内跑，criterion 逐字取自 `goals/AC-1038-settle-claims-and-recover-crashed-attempts.md` 的 `criterion:` 行；该文件即 fan-in 快进到权威 root 的同一字节内容）：`node --test plugin/test/claim-settlement-recovery.test.mjs` ⇒ **exit 0**，`tests 7 / pass 7 / fail 0 / cancelled 0 / skipped 0 / todo 0`，`duration_ms 4743.85`。七条测试名逐面覆盖：`AC-1038/a a terminal outcome settles EXACTLY its own Claim identity (token AND generation, not 'some claim')`、`AC-1038/b crash recovery is IDEMPOTENT — the same crash event replayed twice takes effect ONCE`、`AC-1038/c crash recovery is OWNER-FENCED — the crashed attempt cannot settle the generation that replaced it`、`AC-1038/d delayed/duplicate terminal events are SAFE — a late settlement cannot take a newer claim`、`AC-1038/e a settlement CANNOT REMOVE a newer generation — zero delete pushes, marker and ledger unchanged`、`AC-1038/f INVENTORY the Worker Driver terminal-outcome path does not call the release primitive (zero, with a positive control)`、`AC-1038/g ISOLATION every ls-remote/fetch/push targeted THIS run's mkdtemp bare remote (guard violations: 0)`。行为面全部落在**真实生产原语**上（`release-task.sh` → `claim-task.ts --release` 的 identity 比较 / marker+entry 一致检查 / oid 租约删除 / identity 检查后丢弃 entry；`claim-task.sh --reclaim` 的 generation 前进与 token 轮换），非重实现；载体只 import 生产的 `identityMatches` / `decodeLedger` / `parseMarkerIdentity` / `markerRef` / `codeOnlyText`。**驱动侧读数**：`worker-driver --verify-run` ⇒ `classification: green`（`exitCode 0 / wallMs 62096`，argv = 同一 `bash scripts/test.sh --for-task gap-goal926-ac1038-claim-settlement-recovery --allow-thin`）；`--verify-rerun` ⇒ `nothing-to-rerun`（exit 0）；合并 develop 后同一 scoped 门再跑 ⇒ **exit 0**，选择集含 `+ plugin/test/claim-settlement-recovery.test.mjs`，`tests 7 / pass 7 / fail 0`。⚠️ 首次 `--verify-run` 为 `not-evaluated`（`exitCode 3`，`reason: no-failing-lines-in-suite-log`），根因是 worktree 缺预构建产物（`PREBUILT_DIST_MISSING: packages/quay/dist/quay.js`、`packages/quay-native/dist/quay-native.js`）；按 CLAUDE.md「build 只作为真实 build 步骤运行」在 worktree 内跑 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（exit 0，dist 为 gitignored 产物）后重跑才得 green —— ⛔ 未把 exit 3 当通过。⚠️ 边界如实：`AC-1038/f` 的读数为 **Worker Driver 的终态路径尚未调用 release 原语**（`worker-driver.ts` code 位置 0 命中，正向控制在同一谓词上对 `claim-task.sh` 的真实调用点 `local release_args=(--release …)` 命中）——本任务证明的是**结算原语的语义**，⛔ 不声称 driver 已接线。
- [x] AC2｜负臂（同载体能被打红）：至少三条**独立**负臂，各自 exit 1 且首句可归因——①结算释放了别人的/旧 generation 的 Claim；②崩溃事件重放导致二次结算（幂等被打破）；③一个晚到的 release 抹掉了更新的 generation。贴三条注入名、exit code 与 stderr 首句；默认（无注入）exit 0 ⇒ 绿不是恒绿。 — 逐臂读数（每条均 **exit 1**，注入经 `QUAY_AC1038_ARMS=<arm> node --test plugin/test/claim-settlement-recovery.test.mjs`）：① `settle-wrong-identity`（结算改为呈现「当前被 Claim 的那条 identity」而非本次 attempt 自己的 token+generation）⇒ exit 1，`tests 7 / pass 4 / fail 3`，首句 `AssertionError [ERR_ASSERTION]: AC-1038/c the replacement claim must survive a stale recovery: the canonical entry changed`；② `replay-double`（崩溃事件重放重新施加终态效果＝再 claim，而不是识别「已结算」）⇒ exit 1，`tests 7 / pass 6 / fail 1`，首句 `AssertionError [ERR_ASSERTION]: AC-1038/b crash replay applied the terminal effect twice: the second replay must leave the claim settled (no marker resurrected)`；③ `late-unqualified`（复现修前行为：无租约的 `git push --delete`，即「marker 存在 ⇒ 归你」）⇒ exit 1，`tests 7 / pass 4 / fail 3`，首句 `AssertionError [ERR_ASSERTION]: AC-1038/c the replacement claim must survive a stale recovery: the marker oid changed`。三条互相独立（各自只替换一个具名缺陷，且 ② 只打红 b、① 与 ③ 分别落在「canonical entry 被抹」与「marker oid 被抹」两个可区分的损伤读数上）。默认（无该 env）同一命令 **exit 0 / 7 pass / 0 fail** ⇒ 绿不是恒绿。
- [x] AC3｜不碰生产 remote 且边界不越：全轮只在 `mkdtemp` 的临时 bare remote 上取数（贴 `remote.origin.url` 指向临时目录的读数）；`git diff --name-only develop...HEAD` 只含本任务 Touches；⛔ 不改 `plugin/scripts/claim-task.ts` 的 ledger wire format（只消费它已落地的 release/reclaim 原语）。 — ① **origin 读数**（`AC-1038/g` 以 `t.diagnostic` 逐 world 打印，5 个 world 全在 `/tmp` 的 mkdtemp 下）：`A=/tmp/claim-settle-exact-HofJBa/shared.git B=… bare=true`、`/tmp/claim-settle-idem-wM2o9z/…`、`/tmp/claim-settle-fence-QRQtLs/…`、`/tmp/claim-settle-late-DqBopp/…`、`/tmp/claim-settle-nogen-99fsYG/…`，汇总 `worlds=5 violations=0 audited_git_invocations=176 entry_point_runs=19`。物理隔离不是承诺：PATH `git` shim 对**每一次** ls-remote/fetch/push 解析 remote，落在本 run bare repo 之外即 exit 97 并留 `violation:` 行，该行为 0；旁证是这 176 次被审计的调用（守卫不是空转）。② **边界读数（如实说明读法）**：本任务以 `goal/GOAL-926` 为 base（worktree 由此建立），`git diff --name-only develop...HEAD` 得 **24** 个文件——那是 goal 分支自身相对 develop 的分叉（属其它 lane 的既有提交），不是本任务的写入；本任务实际写入的读法（merge develop 前）`git diff --name-only goal/GOAL-926...HEAD` = **仅 1 个文件** `plugin/test/claim-settlement-recovery.test.mjs`，与本任务 `## Touches` 一致（本任务两笔提交 `git log --name-only` 去重同样只有这 1 个文件）。⚠️ merge develop **之后**同一三分点命令会把 develop 已落地的文件也列进来（三分点仍是最初分叉点），故**持久读法**是驱动 fan-in 用的那条：`anti-drift-touches-check.ts --task gap-goal926-ac1038-claim-settlement-recovery --worktree <wt> --merge-target goal/GOAL-926` ⇒ `BASELINE: merge target 'goal/GOAL-926' is a goal line behind the landing baseline 'develop' … judging task …'s own commits (two-line base)` + **`ANTI-DRIFT OK: … 1 actual file(s), all within declared Touches (2 glob(s))`**（exit 0）。③ `git diff --stat goal/GOAL-926...HEAD -- plugin/scripts/claim-task.ts` = **0 行**（wire format 与 release/reclaim 实现零改动；任务文件本身经 Provider ABI 写，不在 worktree diff 内）。`goals/` 零改动。scoped 门缓存按 `develop=da138f0fb09f8825381ea91589b5232e417c3209` 落盘。

## DoD

- **真实落地（不是文件存在）** = `plugin/test/claim-settlement-recovery.test.mjs` 在任务 worktree 里存在、被真实执行、AC-1038 的 criterion 在权威 root 上 **exit 0**（`tests>0 / fail=0`），且五个行为面各至少一条具名断言；⛔ 「文件存在」「tests 0 通过」都不算。
- **可被打红**：AC2 的三条负臂各自 exit 1 且首句可归因；默认路径 exit 0。
- **无越界**：`goals/` 零改动（⛔ 不激活 AC-1038）；其它五条 AC 的载体路径仍 absent；生产 remote 零写。
- 该轴仍暗,理由:本任务只新增一个测试载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1038-claim-settlement-recovery.md
- plugin/test/claim-settlement-recovery.test.mjs (new)
