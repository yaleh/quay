---
id: gap-ac1020-coldstart-real-project-roots
title: 生产 cold-start 载体的多 workspace 读数由入参个数派生的 kind 标签决定而非验证：让 producer
  验证真实项目根、例程可声明它们，并把 ≥2 个真实项目根跑进 warmup.workspaces[]（AC-1020）
status: ready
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

- [ ] AC1｜**P1 验证判定可失败（producer 单测 + mutation control）**：`bash scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ exit 0，输出含 P3 的 (a)–(e) 新臂与既有 A–M；贴 `tests/pass/fail` 计数与逐臂名。再贴 mutation control：把 P1 判定改成恒真后重跑同一条命令 ⇒ (b)(c)(d) 三臂红（贴 fail 计数与首个断言差异），随后按原字节恢复并重跑回 exit 0。
- [ ] AC2｜**P2 声明面 + 接线 + freshness clause（routine 单测）**：`bash scripts/test.sh plugin/test/coldstart-carrier-routine.test.mjs` ⇒ exit 0，输出含 P3 的四个新臂（声明 2 根 ⇒ producer 收到恰好 2 个解析后路径；1 根/空数组/非法项 ⇒ 具名 refused 且 producer 收到空；未声明 ⇒ fixture + 具名 reason；声明集合与载体不一致 ⇒ 不再 `current`），既有 A/A-negative/A2/B/C/D/D2/D3/D4/E/F/G/H 全绿；贴计数与逐臂名。并贴 `grep -c 'producerSha' plugin/scripts/coldstart-carrier-routine.ts` 的改前/改后计数（改后 ≥ 改前，证明 gate ④ 的 producerSha 字段未被本任务删除）。
- [ ] AC3｜**真跑端到端（worktree 根）+ AC-1020 自己的 criterion exit 0**：`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run --root . --workspace <peerA> --workspace <peerB> --interval-minutes 1440` ⇒ exit 0；随后用从 `goals/AC-1020-*.md` frontmatter **读出**的 criterion 在同一 cwd 执行（⛔ 不重打）⇒ exit 0 且 stdout 的 `realRoots` 恰为两个 peer 的 name。贴载体实读的 `warmup.workspaces[]`（2 行，`kind:"operator-supplied"`，每行 `root` = peer 绝对路径、`evidence` 五字段、`frozen/covered/remainingEligible/calls/coverageComplete`）与两个 peer 各自的 `warmupRunId` 载体路径。
- [ ] AC4｜**真载体可证伪（不恒真）**：把 AC3 的载体与两个 peer 的 run 载体拷进一个临时根，逐臂只改一处后跑**同一** criterion：(a) 删掉一行真实根 ⇒ exit 1 且 stderr 含 `UNMET: only 1 of`；(b) 把一行的 `kind` 改成 `generated-fixture` ⇒ exit 1；(c) 删掉 `warmup.workspaces` ⇒ exit 3 且 stderr 含 `NOT-EVALUATED: warmup.workspaces has`。还原后同一临时根 exit 0。逐臂贴 exit code 与 stderr 首句。
- [ ] AC5｜**兄弟 AC 不退步**：在 AC3 得到的**同一份**载体上，从 `goals/AC-994-*.md`、`goals/AC-1005-*.md`、`goals/AC-1008-*.md` 各自读出 criterion 并逐条执行 ⇒ 三条都 exit 0（证明真实根真的排空、`warmup.complete`/`allWorkspaces` 仍真、scheduling/isolation/preview 投影不受影响）；贴三条 exit code 与关键 stdout 片段。⛔ 若真实根排不空以致其中一条非 0：把每根 `eligible/covered/remainingEligible/calls`、run 的 `terminalReason` 与 wall 逐字记进 Evidence，并把本任务停泊为 `needs-human`——⛔ 不改 `complete`/`allWorkspaces` 的定义来换绿。
- [ ] AC6｜**零越界改动**：`git diff --name-only develop...HEAD` 只含 `plugin/scripts/coldstart-warmup-carrier.ts`、`plugin/scripts/coldstart-carrier-routine.ts`、`plugin/test/coldstart-warmup-carrier.test.mjs`、`plugin/test/coldstart-carrier-routine.test.mjs`、`tasks/gap-ac1020-coldstart-real-project-roots.md`；`git diff develop...HEAD -- goals/` 为空（判据未被改动）；`git status --porcelain` 为空（真跑产物全被既有 gitignore 覆盖，未改 `.gitignore`）；`grep -c '^goal_ac: AC-1020' tasks/gap-ac1020-coldstart-real-project-roots.md` = 1。

## DoD

- [ ] DoD1｜**真实根是可复核的，不是自报**：carrier 每行的 `evidence` 能被第三方用同一条命令重算（`loadConfig` + tasks 文件计数 + `readTaskSnapshot` 条数）并逐字段等于载体；换一组 peer 重跑，`realRoots` 名单随之改变（⛔ 不是常量、不是从声明回显）。贴重算输出与载体字段的对照表。
- [ ] DoD2｜**零第二实现**：唯一生产者仍是 `plugin/scripts/coldstart-warmup-carrier.ts`、唯一载体路径仍是 `.quay/report-goal-920-coldstart.json`；未新增脚本/载体路径/`.gitignore` 条目（`ls plugin/scripts | wc -l` 与 `git show develop:plugin/scripts | wc -l` 相等）；真实根的 warmup 载体仍落在**各 peer 自己**的 `.quay/semantic-cache/` 内（贴 `find` 两处路径，证明没有跨根写入）。
- [ ] DoD3｜**运行时声明记录在案**：`loop.coldstart_carrier.workspaces:` 的**逐字**片段（含两个 peer 绝对路径）进 Evidence，并写明 `.quay/config.yml` 在本仓库 gitignored（`.gitignore:649`）⇒ 它是运行时声明而非 git 交付物；同时写清「未声明时回落 fixture + 具名 reason」这一负控制读到的原文。⛔ 不手写仓根载体、⛔ 不声称仓根已刷新（仓根由下一 due 轮刷新）。
- [ ] DoD4｜**判据的判别力落在测量上**：AC1 的 mutation control 与 AC4 的三臂共同证明「真实根」这一读数可被改坏、且改坏后判据非 0；贴出本轮 P1 修复前后**同一**合成根的两次 criterion 读数对比（修复前 `kind` 标签即可 exit 0，修复后同形输入不得出 `operator-supplied`）。

## Touches

- plugin/scripts/coldstart-warmup-carrier.ts
- plugin/scripts/coldstart-carrier-routine.ts
- plugin/test/coldstart-warmup-carrier.test.mjs
- plugin/test/coldstart-carrier-routine.test.mjs
- tasks/gap-ac1020-coldstart-real-project-roots.md
