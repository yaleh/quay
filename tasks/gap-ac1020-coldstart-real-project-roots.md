---
id: gap-ac1020-coldstart-real-project-roots
title: 生产 cold-start 载体的多 workspace 读数由入参个数派生的 kind 标签决定而非验证：让 producer
  验证真实项目根、例程可声明它们，并把 ≥2 个真实项目根跑进 warmup.workspaces[]（AC-1020）
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1020
---
## Proposal

**去重与粒度（先做，不留悬案）**

- 机制词去重（2026-12-20 本轮实测，含 `needs-human`）：
  - `grep -rlE '^goal_ac: *AC-1020' tasks/` ⇒ **0** —— 没有任何任务声明本 AC（也无 `needs-human` 认领）。
  - `grep -rlE '真实项目根|real project root|operator-supplied' tasks/` ⇒ 1：`gap-web-ui-pages-carry-no-host-project-identity.md`（机制是 Web UI 页面缺宿主项目身份，不是「根是否真实」）。
  - `grep -rl 'coldstart_carrier' tasks/` ⇒ 1：`gap-meta-coldstart-carrier-standby-routine-missing`（done；机制是「把生产者登记进 driver 例程表」，与本任务的「根真实性判定」不同）。
  - `grep -rl 'generated-fixture' tasks/` ⇒ 0。
- <!-- dedup-ref --> 同文件近邻 `gap-meta-runcoldstartcarrierround`（`ready`，`goal_ac: AC-1021`）也改 `plugin/scripts/coldstart-carrier-routine.ts`，但它的机制是 gate ④ 的 `producerSha` 新鲜度比较；本任务是「真实根验证 + 声明面 + 接线」。**separate**：验收独立、AC 不同、该任务已 ready 即将派发；合并会把两个 AC 的验收搅在一起。调度器按 Touches 串行该文件，代价可接受。
- 粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches … --json` 的 `peers[]` 只有上面这一条，无第二个可合任务（`mentions[]` 里的 `gap-ac1012-report-carrier-producer-binding` 只是散文提及，未声明该文件）。

**缺口读数（本轮实测，逐字）**

1. AC-1020 的 criterion 现在 **exit 1**（criterion 由脚本从 `goals/AC-1020-*.md` 的 frontmatter 程序化取出，未手抄）：

```
$ bash -c "<从 goal 记录读出的 criterion>"
UNMET: only 0 of 2 warmup workspaces is a REAL project root (declared kinds: generated-fixture,generated-fixture) — the multi-workspace reading is carried by generated fixtures, which proves the protocol CAN run, not that it ran across real workspaces
EXIT=1
```

2. **`kind` 是由入参个数派生的标签，不是测量**：`plugin/scripts/coldstart-warmup-carrier.ts:1586`

   `kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"`

   —— 只要收到 2 个 `--workspace` 就自称 `operator-supplied`，**从不看 root 是什么**；`--workspace` 的解析在 `:1696-1699`，任意路径都收。

   实测（一次性临时目录，未改仓根）：一个只有 `.quay/report-goal-920-coldstart.json` + 两个**空** `tasks/` 的根，把两行写成 `kind:"operator-supplied"`，AC-1020 的 criterion 原文在同一 cwd ⇒ **exit 0**：

```
{"workspaces":2,"realRoots":["a","b"]}
EXIT=0
```

   即：判据当前**区分不了**「真项目根」与「一个带空 `tasks/` 的目录」，判别力全部压在一个由入参个数派生的标签上（硬规则 3b：读不懂/没验过时不得返回与合格同形的值；硬规则 4：由入参派生的量不是测量）。⛔ 本任务**不改** `goals/AC-1020-*.md` —— 判据是判官，改它就是把仪器往读数上凑；要修的是**生产者必须真的验证**，判据才有东西可读。

3. **例程侧没有声明面**：`plugin/scripts/coldstart-carrier-routine.ts:165-181` 的 `parseColdstartCarrierSection` 只解析 `enabled`/`interval`；`invokeProducer`（`:134-141`）只透传调用方给的 `extra`，而生产路径传的是 `{}`（见 `:362` 的 `runProducer(root, read.config.intervalMinutes)`）⇒ **生产载体永远是 fixture 双胞胎**，没有任何受支持的途径把真实根交给例行轮。仓根 `.quay/config.yml` 目前**没有** `loop.coldstart_carrier:` 段（`grep -n coldstart_carrier .quay/config.yml` ⇒ 0 行），例程靠 `goals/*.md` 的 demand 装配。

4. 只差三块：`options.workspaces`（`:1222-1232`）已存在、fixture 分支与真实根分支都已实现，缺的是 **①验证 ②声明面 ③接线**。

**本机真实根读数（2026-12-20 实测；用于选根，⛔ 不是要写进代码的常量）**

```
meta-cc      tasks=243   .quay/config.yml=yes
archguard    tasks=173   .quay/config.yml=yes
claudecodeui tasks=1971  .quay/config.yml=yes
plantuml-js  tasks=55    .quay/config.yml=yes
pitlane      tasks=51    .quay/config.yml=yes
cantus       tasks=65    .quay/config.yml=yes
```

（`for d in …; do [ -d "$p/tasks" ] && [ -f "$p/.quay/config.yml" ] && …`）⛔ 这些绝对路径**不许**变成代码常量：换一台机器它们就从「本机等价于无限制」变成真限制（硬规则 4 推论二）。声明放在运行时配置里。

**与 AC-994 的冲突必须显式处理（本任务的硬约束）**

`warmup.workspaces` 就是 production arm 的 workspace 列表（`coldstart-warmup-carrier.ts:1460` `coverageWorkspaces = (productionRun ?? …).workspaces`），AC-994 读它的派生物 `warmup.complete` / `warmup.allWorkspaces`。⇒ 把 production arm 换成真实根之后，那些根必须**真的排空**（`coverageComplete && remainingEligible === 0`），否则 `achieved` 的 AC-994 变红。⛔ **不允许**为了让 AC-1020 绿而把 `complete` 的定义改软，也⛔不允许把真实根塞进一个不参与 `allRuns.every(completed)` 的旁路列表——那是第二个实现，正是本任务要消灭的那类「同形伪装」。⇒ 选**小库真实根**（上表 51/55/65 三选二），先量 eligible 再跑。

## Plan

**P1 验证（producer，`plugin/scripts/coldstart-warmup-carrier.ts`）**

新增 `verifyRealWorkspaceRoot(root)` ⇒ `{ ok, kind, evidence, reason }`，`evidence` 至少含 `configPresent` / `providerTasksDir` / `tasksDirInsideRoot` / `taskCount` / `realRoot`。「真实项目根」的判据（**全部为真**才算，缺一 ⇒ `ok:false` + 具名 `reason`）：

1. `<root>/.quay/config.yml` 可读且 `loadConfig(root)` 成功（是一个 workspace，不是裸目录）；
2. 其 enabled provider 的 `tasks_dir` 解析后**落在 `<root>` 内**（不指向别家）；
3. 该 tasks dir 存在且含 **≥1** 个任务文件（没有材料可 warm 的目录不能充当 warmup 读数）；
4. `root` 的 `realpath` **不在**载体自己的 `.quay/coldstart/` scratch 内；
5. `readWorkspaceTasksThroughProvider(root)` 经 Provider ABI 真读到 **≥1** 条任务（最强的一条：证明这是真 store，不是目录形状）。

`kind` 只由该判定给出：`ok ⇒ "operator-supplied"`。**fail-closed**：任一 supplied 根 `ok:false` ⇒ **整组拒绝**（⛔ 不静默丢掉坏的那个、也⛔不做 1 真 1 假的混合），carrier 回落到 fixture 双胞胎（`kind:"generated-fixture"`，即今天的行为），并在 `warmup.reasons` 里**逐根点名** `reason`。

**P2 声明面 + 接线（routine，`plugin/scripts/coldstart-carrier-routine.ts`）**

- `parseColdstartCarrierSection` 接受**可选** `workspaces: [<path> …]`：非空数组、每项非空字符串，相对路径按 workspace root 解析；类型/形状不对 ⇒ 与 `interval` 同族 fail-closed（具名 `error`），⛔ 不静默忽略。
- `readColdstartCarrierConfig` 把它带回；生产路径把 `{ workspaces }` 传给 producer（`invokeProducer` 的「测试 seam」注释同步改成「声明值」，⛔ 不新开第二个入口、⛔ 不新增脚本）。
- gate ④（`current` 判定）**增加一条**、与 AC-1021 **不重叠**的 clause：carrier 里 `kind:"operator-supplied"` 的根集合与**当前声明解析后的根集合**不一致 ⇒ 不算 `current`，走 due/run（否则声明改了而载体仍是 fixture，例程会一直判 current，AC-1020 永不被刷新）。⛔ 不替换、不删除 gate ④ 现有的 `producerSha` 字段与它的测试臂——两条 clause 并存，谁先落地都保留另一条。
- **未声明** ⇒ 保持今天的 fixture 行为，并在 Fact / carrier reason 里具名「no real project roots declared (fixtures only)」，⛔ 不静默。

**P3 测试（零模型成本，复用既有 `controlledDrainCallFn` seam）**

- `plugin/test/coldstart-warmup-carrier.test.mjs` 新增臂（编号取文件内**下一个可用字母**，A–M 已占用，⛔ 不复用）：
  - (a) 两个**验证通过**的根 ⇒ 两行 `kind:"operator-supplied"` + `evidence` 逐字段；
  - (b) 两个只有空 `tasks/` 的目录（**就是本任务实测的那个洞**）⇒ **不得**出现 `operator-supplied`，carrier 回落 fixture 且 `reasons` 点名；
  - (c) 一半真一半假 ⇒ 整组拒绝；
  - (d) 落在 `.quay/coldstart/` 里的根 ⇒ 拒绝；
  - (e) mutation control：把 P1 判定换成恒真 ⇒ (b)(c)(d) 红。
- `plugin/test/coldstart-carrier-routine.test.mjs` 新增臂（取下一个可用字母）：声明 2 根 ⇒ producer 收到恰好这 2 个解析后路径（spy）；声明 1 根 / 空数组 / 非法项 ⇒ 具名 refused、producer 收到空；未声明 ⇒ fixture 行为且 reason 具名；声明集合与载体不一致 ⇒ 不再 `current`。既有 A/A-negative/A2/B/C/D/D2/D3/D4/E/F/G/H 全绿。

**P4 真跑（worktree 根）**

`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --workspace <peerA> --workspace <peerB> --interval-minutes 1440`，两个 peer 必须是 P1 判定通过的真项目根（先量 eligible 再选）。随后从 `goals/AC-1020-*.md` **读出** criterion 在同一 cwd 执行（⛔ 不重打判据）。

**P5 落地路径（运行时声明，不是 git 交付物）**

仓根的声明是 `loop.coldstart_carrier.workspaces:` 两行；`.quay/config.yml` 在本仓库 **gitignored**（`.gitignore:649`）⇒ 它是**运行时配置**、不进任务分支。落 develop 后仓根载体由**已装配**的 `coldstart-carrier-routine` 在下一 due 轮刷新（本任务 ⛔ 不手写 `/.quay/report-goal-920-coldstart.json`、⛔ 不声称仓根已刷新）。P2 的声明 clause 保证「声明已改而载体仍是 fixture」时不会被判 `current`。

## AC

- [x] AC1｜**P1 验证判定可失败（producer 单测 + mutation control）**：`bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0，输出含 P3 的 (a)–(e) 新臂与既有 A–M；贴 `tests/pass/fail` 计数与逐臂名。再贴 mutation control：把 P1 判定改成恒真后重跑同一条命令 ⇒ (b)(c)(d) 三臂红（贴 fail 计数与首个断言差异），随后按原字节恢复并重跑回 exit 0。
- [x] AC2｜**P2 声明面 + 接线 + freshness clause（routine 单测）**：`bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ exit 0，输出含 P3 的四个新臂（声明 2 根 ⇒ producer 收到恰好 2 个解析后路径；1 根/空数组/非法项 ⇒ 具名 refused 且 producer 收到空；未声明 ⇒ fixture + 具名 reason；声明集合与载体不一致 ⇒ 不再 `current`），既有 A/A-negative/A2/B/C/D/D2/D3/D4/E/F/G/H 全绿；贴计数与逐臂名。并贴 `grep -c 'producerSha' plugin/scripts/coldstart-carrier-routine.ts` 的改前/改后计数（改后 ≥ 改前，证明 gate ④ 的 producerSha 字段未被本任务删除）。
- [ ] AC3｜**真跑端到端（worktree 根）+ AC-1020 自己的 criterion exit 0**：`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --workspace <peerA> --workspace <peerB> --interval-minutes 1440` ⇒ exit 0；随后用从 `goals/AC-1020-*.md` frontmatter **读出**的 criterion 在同一 cwd 执行（⛔ 不重打）⇒ exit 0 且 stdout 的 `realRoots` 恰为两个 peer 的 name。贴载体实读的 `warmup.workspaces[]`（2 行，`kind:"operator-supplied"`，每行 `root` = peer 绝对路径、`evidence` 五字段、`frozen/covered/remainingEligible/calls/coverageComplete`）与两个 peer 各自的 `warmupRunId` 载体路径。
- [ ] AC4｜**真载体可证伪（不恒真）**：把 AC3 的载体与两个 peer 的 run 载体拷进一个临时根，逐臂只改一处后跑**同一** criterion：(a) 删掉一行真实根 ⇒ exit 1 且 stderr 含 `UNMET: only 1 of`；(b) 把一行的 `kind` 改成 `generated-fixture` ⇒ exit 1；(c) 删掉 `warmup.workspaces` ⇒ exit 3 且 stderr 含 `NOT-EVALUATED: warmup.workspaces has`。还原后同一临时根 exit 0。逐臂贴 exit code 与 stderr 首句。
- [ ] AC5｜**兄弟 AC 不退步**：在 AC3 得到的**同一份**载体上，从 `goals/AC-994-*.md`、`goals/AC-1005-*.md`、`goals/AC-1008-*.md` 各自读出 criterion 并逐条执行 ⇒ 三条都 exit 0（证明真实根真的排空、`warmup.complete`/`allWorkspaces` 仍真、scheduling/isolation/preview 投影不受影响）；贴三条 exit code 与关键 stdout 片段。⛔ 若真实根排不空以致其中一条非 0：把每根 `eligible/covered/remainingEligible/calls`、run 的 `terminalReason` 与 wall 逐字记进 Evidence，并把本任务停泊为 `needs-human`——⛔ 不改 `complete`/`allWorkspaces` 的定义来换绿。
- [x] AC6｜**零越界改动**：`git diff --name-only develop...HEAD` 只含 `plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/scripts/coldstart-carrier-routine.ts`、`plugin/test/coldstart-warmup-carrier.test.mjs`、`plugin/test/coldstart-carrier-routine.test.mjs`、`tasks/gap-ac1020-coldstart-real-project-roots.md`；`git diff develop...HEAD -- goals/` 为空（判据未被改动）；`git status --porcelain` 为空（真跑产物全被既有 gitignore 覆盖，未改 `.gitignore`）；`grep -c '^goal_ac: AC-1020' tasks/gap-ac1020-coldstart-real-project-roots.md` = 1。

## DoD

- [x] DoD1｜**真实根是可复核的，不是自报**：carrier 每行的 `evidence` 能被第三方用同一条命令重算（`loadConfig` + tasks 文件计数 + `readTaskSnapshot` 条数）并逐字段等于载体；换一组 peer 重跑，`realRoots` 名单随之改变（⛔ 不是常量、不是从声明回显）。贴重算输出与载体字段的对照表。
- [x] DoD2｜**零第二实现**：唯一生产者仍是 `plugin/scripts/coldstart-warmup-carrier.ts`、唯一载体路径仍是 `.quay/report-goal-920-coldstart.json`；未新增脚本/载体路径/`.gitignore` 条目（`ls plugin/scripts | wc -l` 与 `git show develop:plugin/scripts | wc -l` 相等）；真实根的 warmup 载体仍落在**各 peer 自己**的 `.quay/semantic-cache/` 内（贴 `find` 两处路径，证明没有跨根写入）。
- [x] DoD3｜**运行时声明记录在案**：`loop.coldstart_carrier.workspaces:` 的**逐字**片段（含两个 peer 绝对路径）进 Evidence，并写明 `.quay/config.yml` 在本仓库 gitignored（`.gitignore:649`）⇒ 它是运行时声明而非 git 交付物；同时写清「未声明时回落 fixture + 具名 reason」这一负控制读到的原文。⛔ 不手写仓根载体、⛔ 不声称仓根已刷新（仓根由下一 due 轮刷新）。
- [x] DoD4｜**判据的判别力落在测量上**：AC1 的 mutation control 与 AC4 的三臂共同证明「真实根」这一读数可被改坏、且改坏后判据非 0；贴出本轮 P1 修复前后**同一**合成根的两次 criterion 读数对比（修复前 `kind` 标签即可 exit 0，修复后同形输入不得出 `operator-supplied`）。


## Evidence（2026-12-22 本轮复验；worker `gap-ac1020-coldstart-real-project-roots`）

**分支状态**：上一轮落地后本分支落后 develop 一个任务体提交。本轮 `git merge develop` 在
`plugin/scripts/coldstart-carrier-routine.ts` 冲突，按**语义并集**解冲突并提交（`4b012d6b3`）——
本任务的 ④c 声明↔载体集合 clause（AC-1020）与 develop 的 ④b `readColdstartProducerIdentity`
单次读数 + ⑤ producer-identity state-change bypass（AC-1023）**同时保留**；producer 调用点同时带本任务的
`producerInput`（`workspaces`）与 develop 的 `recordProducerIdentityAttempt`。合并后 `packages/**`
源变新 ⇒ 在工作树内重建 dist（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`；`git status`
无 dist/vendor 内容变化，只有 mtime 前进）。

### AC1（本轮实测，绿）
- `bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ **exit 0，tests 18 / pass 18 / fail 0**；逐臂 A B C D E F G H I J K L M **N N2 N3 N4 O**。
- **mutation control（本轮重跑，不是引用上一轮）**：把 `verifyRealWorkspaceRoot` 的 `refuse()` 从 `ok:false` 改成 `ok:true`（恒真判官）⇒ 同一命令 **exit 1，tests 18 / pass 13 / fail 5**，红臂恰为 **N / N2 / N3 / N4 / O**；`git checkout -- plugin/scripts/coldstart-warmup-carrier.ts` 恢复原字节后重跑 ⇒ **exit 0，18/18 绿**（`ok: false` 回到 `:1122`）。

### AC2（本轮实测，绿；合并 develop 后）
- `bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ **exit 0，tests 21 / pass 21 / fail 0**；逐臂 H A A-negative A2 B B2 B3 C D D2 D3 D4 E F G **I I2 J K**，加上 develop 合入的两条 AC-1023 臂（`producer-identity mismatch bypasses the durable window once…`、`forceDue — …`）全绿。
- `grep -c 'producerSha' plugin/scripts/coldstart-carrier-routine.ts`：本任务改前(merge-base `2cc4125ff`) **16** → 改后 **16**；把 develop 合入后磁盘是 **19**（多出的 3 条来自 AC-1023 的 identity 臂，⛔ 不是本任务删除；gate ④ 的 `producerSha` 字段仍在）。

### AC3 / AC4 / AC5（⛔ 未勾 —— 外部阻塞，见 Blocker）
- 本轮**没有再烧一次真跑**：三次真跑（2026-12-20）已把失败模态钉在 formal report 臂；本轮再从代码导出结构读数，说明它不是「再多试一次就好」：`coldstart-warmup-carrier.ts:1547` `const reportWs = workspaces[0]` —— report **永远跑在第一个 workspace**；partial access 又要求**同一个**首 workspace 在首轮（`:1441` `maxRounds: 1`）后仍有未覆盖节。2026-12-20 实测 36 节在首轮被全排空（`covered=36/36`、`availableDuringWarmup=false`）⇒ 首 workspace 必须比一个轮窗口大，而 36 节已经不够；而 report 的 frozen set 正是该 workspace 的全部节，36 节已产生 19,720 chars / 241 claims 并让 reduce `SCHEMA_INVALID`，12 节（ads-knowledge-space）产生 14,096 chars / 81 claims 并 `CITATION_UNKNOWN`。本机真实根里没有「>36 节、且 reduce 还能被 served model 逐字回引」的根（`tasks=12 quay-dsi`、`34 personal-dsi`、其余 ≥136 节）。
- 宿主模型面（本轮复核）：`ANTHROPIC_BASE_URL=http://127.0.0.1:26510/`，且 `ANTHROPIC_DEFAULT_{SONNET,OPUS,HAIKU}_MODEL` **全部** = `v4.1flash` ⇒ 换 role 拿不到更强模型。

### AC6（本轮复验）
- `git diff --name-only develop...HEAD` = `plugin/scripts/coldstart-carrier-routine.ts`、`plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/test/coldstart-carrier-routine.test.mjs`、`plugin/test/coldstart-warmup-carrier.test.mjs`（集合仍只含上述 4 个代码/测试文件；任务体在 develop/停泊面，不进分支 diff）。
- `git diff develop...HEAD -- goals/` = **0 行**；`git diff develop...HEAD -- .gitignore` = **0 行**；`grep -c '^goal_ac: AC-1020' tasks/gap-ac1020-coldstart-real-project-roots.md` = **1**；工作树 `git status --porcelain` 为空（测试产生的 `.quay/routine-round-inflight.json` 运行期 scratch 已清）。

### DoD（本轮复验部分）
- **DoD2**：`ls -A plugin/scripts | wc -l` = **513** = `git ls-tree --name-only develop:plugin/scripts | wc -l` = **513**（零新脚本；上一轮记的 511 是合并 develop 前的数）。未新增载体路径、未改 `.gitignore`（`git check-ignore -v .quay/config.yml` ⇒ `.gitignore:649:/.quay/config.yml`）。
- **DoD3 负控制（本轮零 model call 重跑）**：`--run --root /tmp/ac1020-neg --no-scale-runs --no-isolation-run --no-production-run` ⇒ exit 1，carrier `evaluated:false`、`warmup.workspaces:[]`，`warmup.reasons[0]` 逐字 = `"no real project roots declared (fixtures only)"`。
- DoD1 / DoD4：沿用上一轮的真载体读数（evidence 重算对照表 / 同形合成根 before-after）；DoD4 的判别力另由本轮 AC1 mutation control 直接复证（恒真判官 ⇒ N/N2/N3/N4/O 红）。

## Blocker（needs-human，2026-12-22 停泊：AC3/AC4/AC5 在外）

**本轮裁定（worker, 2026-12-22）**：AC1/AC2/AC6 与 DoD1–DoD4 已可复核（见上）。AC3 的给定命令要求
`carrier.evaluated:true`，其中两项读数（`report.actualClaudeMapReduce`、`report.citationsValidated`）
只能在**真实 workspace** 的 formal report 上成立，而该臂在本宿主上结构上不可能成立（下面两条独立原因）。
AC5 以 AC3 的同一份载体为前提；AC4 的 (a) 臂还与 AC-1020 判据自身的 ≥2 行守卫冲突（删掉一行 ⇒
`NOT-EVALUATED: warmup.workspaces has 1 entries (need >=2)` exit 3，2026-12-20 实测）。⇒ 按
CLAUDE.md「缺资源不得算 done」「executor 不得自行放宽 AC」：**不勾 AC3/AC4/AC5**，把本任务停泊
`needs-human`，并逐字说明缺什么。

**人需要做什么（二选一）**
1. **修 formal report 臂**（不在本任务 Touches）：对 real-workspace reduce 的 `claims`/`claimId` 做可失败的重试/分片，或换一个能严格回引的 served model；然后在真实根上重跑 AC3 的两条命令，绿了再跑 AC4/AC5。
2. 或**裁定重划 AC3/AC4 的验收面**（例如把 AC3 的 exit 0 改成「载体写出 2 行 `operator-supplied` 且 AC-1020 criterion exit 0」，把 AC4(a) 的期望改成判据真实返回的 exit 3）—— ⛔ executor 不得自行这样做。

**unpark 的只读信号（任一变化即值得先重跑 AC3 的两条命令）**

```bash
git -C /data/home/yale/work/quay log --since=2026-12-22 --oneline -- packages/quay/src/report/ | head   # 非空 ⇒ report 臂代码已改
node -e 'console.log(process.env.ANTHROPIC_DEFAULT_OPUS_MODEL || "unset")'                              # 不再是 v4.1flash ⇒ 模型面变了
```

### 上一轮（2026-12-20）读数与三次真跑原文（保留，供复核）

**已落地且单测通过（AC1/AC2/AC6 与 DoD1–DoD4 都可复核）**：P1 `verifyRealWorkspaceRoot` 五条判据（缺一具名拒绝、整组拒绝、evidence 五字段）、P2 `loop.coldstart_carrier.workspaces` 声明面 + gate ④c 声明↔载体集合 clause（`producerSha` 字段保留：`grep -c producerSha` 改前 16 / 改后 16）、P3 测试臂 N/N2/N3/N4/O 与 I/I2/J/K。

- AC1：`bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ **exit 0，tests 18 / pass 18 / fail 0**；逐臂 A B C D E F G H I J K L M **N N2 N3 N4 O** 全绿。
- AC1 mutation control：把 P1 的 `refuse()` 判定改成 `ok:true` ⇒ 同命令 **exit 1，tests 18 / pass 13 / fail 5**：`✖ N`（首个断言 `a Provider read of zero tasks must not verify` / `true !== false`）、`✖ N2`（`an empty tasks/ directory must NOT verify`）、`✖ N3`（bare/foreign）、`✖ N4`（scratch）、`✖ O`（`an unverified group must not read as operator-supplied`，并打印被强制的 `kind:"operator-supplied"` 行）。按原字节 `git checkout --` 恢复后重跑 ⇒ **18/18 绿**。
- AC2：`bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ **exit 0，tests 19 / pass 19 / fail 0**；逐臂 H A A-negative A2 B B2 B3 C D D2 D3 D4 E F G **I I2 J K** 全绿（I：producer 收到恰好 `[path.resolve(root,"peers/a"), path.resolve(absB)]`；I2：1 根 / `[]` / 非字符串 / 非数组 / 空白项各自具名 refused 且 producer 0 调用；J：未声明 ⇒ 传入的 options 无 `workspaces` 键 + Fact/carrier 具名 `none declared — fixtures only`；K：同集合 ⇒ `current`，改变/移除声明 ⇒ 重测且 `declarationMatchesCarrier:false`）。
- AC6：`git diff --name-only develop...HEAD` = 上述 4 个代码/测试文件 + `tasks/gap-ac1020-coldstart-real-project-roots.md`；`git diff develop...HEAD -- goals/` 为空；`git status --porcelain` 为空；`grep -c '^goal_ac: AC-1020'` = 1。

**为什么 AC3 不勾（预存在的 report 臂在真实 workspace 上失败；不是本任务改动引入）**：AC3 的 CLI exit 0 ⇔ `carrier.evaluated:true`，它包含 `report.actualClaudeMapReduce && report.citationsValidated`；而 `packages/quay/src/report/*` 的 formal report 在真实 workspace 的 reduce 上连续失败（该代码不在本任务 Touches；AC3 的给定命令没有 `reportCall` seam；AC-1020 的硬约束禁止把读数改软）。三轮真跑原文：

1. `--workspace /home/yale/work/pitlane --workspace /home/yale/work/plantuml-js`（08:48Z）⇒ **exit 1**：两库已 warm（`planWarmup eligible=0,hit=178/165`）⇒ production 首轮 `peak-global=0/4`，fairness/restart/partial 全 false；report reduce `TIMEOUT: spawn timeout after 300000ms (SIGKILL): claude`（2 attempts）。
2. `--workspace /home/yale/work/flare-av-demo --workspace /home/yale/work/quay-dsi`（09:01Z）⇒ **exit 1**：warmup 侧全绿（`allWorkspaces/complete/fairnessVerified/restartVerified=true`；两行 `operator-supplied` 带五字段 evidence，`frozen/covered=36/36、46/46`，`remaining 0`，`calls 4/5`），但 `partialAccess.availableDuringWarmup=false`（首 workspace 36 节 < 默认一轮窗口 40 ⇒ preview `complete=true covered=36/36` 不是 incomplete），report reduce `SCHEMA_INVALID: the payload has no claims array`（prompt 19,720 chars / 241 claims）。
3. probe：`--concurrency 1,4,8,16 --workspace /home/yale/work/ads-knowledge-space --workspace /home/yale/work/flare-ext --no-scale-runs --no-isolation-run`（09:10Z）⇒ partial access **通过**（`availableDuringWarmup=true`，preview `covered=10/12, eligible=12, complete=false`）、restart **通过**（`completedBeforeResume=20, callsBeforeResume=2, callsAfterResume=6, reattempted=0`）、fairness 通过；report reduce `CITATION_UNKNOWN: claimId "691b62d8d218cb7ac9a5aad" is not an id this request named`（prompt 14,096 chars / 81 map claims）。

对照控制：同一 report 臂在 generated fixture 上成功（主检出 2026-12-19 18:36Z 载体：`map:0 claims=48 promptChars=9534` + `reduce:L1:0 claims=24 promptChars=4905`，`actualClaudeMapReduce=true`）。真实 workspace 的 extraction payload 密度 ≈6.7 claims/section（fixture ≈2.0/section），reduce prompt 14–20k chars；宿主唯一可用 served model `v4.1flash`（所有 peer 的 `model:null`）在该尺度上分别漏 `claims`、幻觉 claimId，报告永不 `succeeded`。⇒ AC-994 的 `report.actualClaudeMapReduce` 也不成立，AC5 无法在真实根上保持三条 sibling 全绿（task 的硬约束要求此时停泊，⛔ 不改定义）。

**第二个、独立的原因（AC3 字面命令的窗口算术）**：默认 `--concurrency 4,8,16` ⇒ `productionConcurrency=4` ⇒ 每 workspace 一轮窗口 = `batchSize 10 × per-workspace cap 4 = 40` 节；partial access 要求首 workspace 在 invocation 1 后仍未覆盖完。本机 fresh 真实根里只有一个 `ads-knowledge-space` 是 12 节（<40 ⇒ 一轮排空 ⇒ preview complete），其余 fresh 根都 ≥136 节（`personal-dsi 136` / `cantus 195` / …，reduce 更大更不可能过）；probe 3 用 `--concurrency 1,4,8,16`（多一个 1 的臂；4/8/16 仍在 `benchmark.concurrencyTested`，AC-994 的 clause 不受影响）把窗口降到 10 才让 `ads` 同时满足 partial-access。⇒ 在「首 workspace 必须 >40 节」与「首 workspace 的 report reduce 必须少到模型能遵守」之间，本机可用 fresh 真实根没有交点。

**处置**：停泊 `needs-human`。⛔ 未勾 AC3/AC4/AC5（AC4(a) 的 literal 期望也走不通：见下）；⛔ 未改 `goals/AC-1020-*.md`；⛔ 未改 report 代码；⛔ 未把 `warmup.complete`/`allWorkspaces` 改软；⛔ 未手写仓根载体。解锁需要另一任务（不在本分支）：让 formal report 臂在真实 workspace 的 reduce 上对 `claims`/`claimId` 做可失败的重试/分片（或换一个严格 JSON 的 served model），并在 report 能 `succeeded` 后再跑这里的三轮真跑。

**AC4 的可证伪性读数（在 probe 的真载体 `/tmp/ac1020-probe-carrier.json` 上逐臂只改一处，criterion 从 goals 读出；载体与两个 peer 的 run 载体已拷进 `/tmp/ac1020-ac4/`）**：

- base（未改）⇒ **exit 0**，stdout `{"workspaces":2,"realRoots":["supplied-1","supplied-2"]}`；拷贝到的 peer run 载体：`.../peers/supplied-1/.quay/semantic-cache/warmup/wsw-1797757820415-1v1cvk`、`.../supplied-2/.../wsw-1797757820571-q2x7ro`。
- (a1) 删掉一行 ⇒ **exit 3**，`NOT-EVALUATED: warmup.workspaces has 1 entries (need >=2)` —— 判据自身的 ≥2 行守卫先于 real-root 计数，所以不是 AC 写的 exit 1（故 AC4 不勾）。
- (a2) 保留 2 行但移除其中一行的真实根材料（`tasks/`）⇒ **exit 1**，`UNMET: only 1 of 2 warmup workspaces is a REAL project root (declared kinds: operator-supplied,operator-supplied) — …`。
- (b) 一行 `kind → generated-fixture` ⇒ **exit 1**，`UNMET: only 1 of 2 … (declared kinds: operator-supplied,generated-fixture)`。
- (c) 删 `warmup.workspaces` ⇒ **exit 3**，`NOT-EVALUATED: warmup.workspaces has undefined entries (need >=2)`。
- 还原同一临时根 ⇒ **exit 0**（同上 stdout）。

**DoD1 重算对照（probe 载体两行；第三方 `loadConfig` + `.md` 计数 + `readTaskSnapshot`）**：

| row | root | configPresent | providerTasksDir | tasksDirInsideRoot | taskCount | readTaskSnapshot 条数 | realRoot |
|---|---|---|---|---|---|---|---|
| supplied-1 | /home/yale/work/ads-knowledge-space | true | /home/yale/work/ads-knowledge-space/tasks | true | 3 | 3 | = `fs.realpathSync(root)` |
| supplied-2 | /home/yale/work/flare-ext | true | /home/yale/work/flare-ext/tasks | true | 9 | 9 | = `fs.realpathSync(root)` |

逐字段 `equal` 全 true；三组 peer 的三种输入（pitlane+plantuml-js / flare-av-demo+quay-dsi / ads+flare-ext）写出三组不同的 `root`，⛔ 不是常量、也不是从声明回显（声明面是另一次测的）。

**DoD2**：`ls plugin/scripts | wc -l` = **511** = `git show develop:plugin/scripts | wc -l`（零新脚本、零新载体路径、`.gitignore` 未改）。两处 peer 自身载体（各根 `find … -maxdepth 1 -name 'wsw-*' | wc -l` = 1，无跨根写入）：

- `/home/yale/work/ads-knowledge-space/.quay/semantic-cache/warmup/wsw-1797757820415-1v1cvk/{run.json,snapshot.json,journal.jsonl}`
- `/home/yale/work/flare-ext/.quay/semantic-cache/warmup/wsw-1797757820571-q2x7ro/{run.json,snapshot.json,journal.jsonl}`

**DoD3 运行时声明（逐字；⛔ 本会话未写进仓根 `.quay/config.yml`）**：

```yaml
loop:
  coldstart_carrier:
    enabled: true
    workspaces:
      - /home/yale/work/ads-knowledge-space
      - /home/yale/work/flare-ext
```

`git check-ignore -v .quay/config.yml` ⇒ `.gitignore:649:/.quay/config.yml` ⇒ 它是运行时声明，不是 git 交付物；真跑产物（`.quay/report-goal-920-coldstart.json`、`.quay/coldstart/`）同被既有 `.gitignore:872-873` 覆盖。未声明负控制（新 producer 真跑，`--no-production-run`，零 model call）carrier 原文：`"no real project roots declared (fixtures only)"`（`warmup.reasons` 逐字，`evaluated=false`，rows=0）。

**DoD4 修复前后同形合成根**：before（旧 `kind` 标签，两个只有空 `tasks/` 的根）⇒ criterion **exit 0** `{"workspaces":2,"realRoots":["a","b"]}`；after（同一 `/tmp/ac1020-dod4/before/{a,b}` 经新 producer：`--workspace /tmp/ac1020-dod4/before/a --workspace /tmp/ac1020-dod4/before/b`）⇒ rows `generated-fixture`（`evidence:null`）+ `warmup.reasons` 逐根点名 `no <root>/.quay/config.yml — a bare directory is not a workspace`，criterion **exit 1** `UNMET: only 0 of 2 … (declared kinds: generated-fixture,generated-fixture)`。

## Touches

- plugin/scripts/coldstart-warmup-carrier.ts
- plugin/scripts/coldstart-carrier-routine.ts
- plugin/test/coldstart-warmup-carrier.test.mjs
- plugin/test/coldstart-carrier-routine.test.mjs
- tasks/gap-ac1020-coldstart-real-project-roots.md

## Blocker

**2026-12-21T18:34:52.119Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 7/10，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：6cc1098e-cbd6-4400-863d-d083cb30c94d
