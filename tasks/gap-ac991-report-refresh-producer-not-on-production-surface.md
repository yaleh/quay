---
id: gap-ac991-report-refresh-producer-not-on-production-surface
title: AC-991 的绿来自一次 worktree 实跑：report-refresh 产出者只在 develop、生产主检出不装配它，而脏任务文件把
  develop→doc 同步冻住（16 次 ff-error）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-991
---
## Finding

AC-991 本轮判据 exit 0，但它不是活机制读数，而是一次性实跑：载体 `.quay/report-goal-920.json` 的 `generatedAt=2026-12-16T19:29:46.990Z`、`runId=rep-20261216T192944Z-40b112`、`refreshIntervalMinutes=720`；`.quay/routine-last-run.json` 记 `report-refresh=1797449380310`（=19:29:40Z）。那次运行由 gap-meta-report-refresh-routine 的任务 worktree（worktree 代码 + 生产 store）执行，不是生产锚点自己的例程表。

生产面没有产出者（三条独立读数，2026-12-16T20:0xZ 采集）：`test -f plugin/scripts/report-refresh-routine.ts` ⇒ ABSENT；`grep -c reportRefresh plugin/scripts/quality-gate-driver.ts` ⇒ 0；唯一锚点进程 pid=4159920 的 `/proc/4159920/cwd -> /data/home/yale/work/quay`、cmdline 为 `driver-anchor.ts __anchor --root /data/home/yale/work/quay`，即六种 driver（含 quality）的内核全部从主检出加载；`.quay/anchor.log` 里 `quality-gate-driver: throughput-ab-refresh 例程已装配` 出现 82 行，`quality-gate-driver: report-refresh 例程已装配` 出现 0 行。

同步被冻住：主检出分支 author 落后 develop 14 个提交且为严格祖先（`develop..author`=0，ff 本应可行），但 `git merge --ff-only` 每次都被同一个已跟踪脏文件挡住 —— `.quay/doc-develop-sync.jsonl` 里 `doc-develop-sync-ff-error` 共 107 条（其中 16 条点名 `tasks/gap-meta-report-refresh-routine.md`，首条 2026-12-16T20:01:32.288Z、末条 20:11:16.537Z），同一文件上另有 `doc-develop-sync-semantic-take-develop-refused`（2026-12-16T20:02:13.633Z，`reason=dirty-working-tree`、`offendingPaths=["tasks/gap-meta-report-refresh-routine.md"]`）—— 人 2026-11-06 裁定的「工作树不干净即有意拒绝」按设计触发了，但随后没有任何清理动作发生，`doc-develop-sync-bidirectional` 有 51 次以 `developToDoc:"error"` 收尾。同族已多次发生（`take-develop-refused` 另见 2026-12-15T04:22:56.619Z 与 2026-12-16T11:51:25.878Z，同样是 `tasks/*.md` 脏文件），不是一次性噪声。

后果可算，不用推断：载体 19:29:46Z 生成、声明 720min ⇒ 2× 窗口在 2026-12-17T19:29Z 关闭；届时生产面若仍无产出者，AC-991 会按它自己的判据变红（它正是为此而写），GOAL-920 唯一在读的 AC-989 与它一起红。

⚠️ 机制词命中【已完成】任务：gap-meta-report-refresh-routine[done, goal_ac=AC-989]（产出者本体）、gap-meta-report-layout[done]、gap-doc-develop-sync-semantic-conflict-resolution[done]、gap-main-manager-doc-doc-only-ff-only-tracking[done]、gap-meta-call-author-develop-take-develop-30[done]。本条 ⛔ 不新建产出者、⛔ 不改 take-develop「有意拒绝」的语义：产出者本体已在 develop，本条补的是「它没到达生产面」+「冻结无人清」。

granularity：`task-granularity-advice.ts --touches plugin/scripts/driver-filters.ts --touches plugin/test/driver-filters.test.mjs` ⇒ `peers: []`、`mentions: []` ⇒ none found（独立受理面，不并入他任务）。

假说（未检验，不当作结论投递，硬规则 4 推论四）：冻结点是「某个 doc 侧状态翻转把该文件写进主检出却没能提交」（同族记忆 native-task-edit-commit-can-fail-silently）。判别手段：清掉该脏文件后 `merge --ff-only develop` 若立刻成功 ⇒ 它是唯一阻塞；若仍失败 ⇒ 假说被证伪，按新实测重写清单，不得照抄本条。

## 假说的判别结果（2026-12-16T20:34Z 实测，硬规则 4 推论四要求的判别动作）

判别支持该假说，且不是叙述推断——是**字节级对照**：

- `git -C /data/home/yale/work/quay rev-parse 86484c662:tasks/gap-meta-report-refresh-routine.md` ⇒ `4afb527b828708cdaf4ecc2733f60d78fefd5a67`（= 解冻那次提交，本地 04:13:42+0800 = 20:13:42Z）
- `git -C /data/home/yale/work/quay rev-parse develop:tasks/gap-meta-report-refresh-routine.md` ⇒ `4afb527b828708cdaf4ecc2733f60d78fefd5a67`（同一个 blob）
- `git -C /data/home/yale/work/quay hash-object tasks/gap-meta-report-refresh-routine.md` ⇒ `4afb527b828708cdaf4ecc2733f60d78fefd5a67`
- 冻结前的版本 `3e456c603:…` ⇒ `a598d8b88799857b0572bb3b19d488580abf95c6`（**不同** ⇒ 若盘上持的是独有内容，blob 就会不同，判据不会同形）

⇒ 盘上当时持有的字节**就是 develop 的字节**（一次「清除未落地原因」写盘没提交），不含 develop 缺失的信息 ⇒ 覆盖它零信息损失。清空后 1 分钟内 `semantic-resolved`（20:14:50Z），23 秒后 `doc-develop-sync-not-ff {ahead:1,behind:0,benign:true}` 与 `doc-develop-sync-bidirectional {developToDoc:"not-ff",docToDevelop:"true"}`（20:14:56Z）；其后 22 分钟（20:13:18Z→20:35:21Z）`doc-develop-sync-ff-error` 0 条、`developToDoc:"error"` 0 条（末条分别 20:12:40.612Z / 20:13:18.013Z）；期间 develop 又前进到 `af0c683b`（goals 写盘）而主检出 HEAD 同步跟上（20:36:15Z 两 ref 相等）。

⇒ 缺陷不是「机制在管、只是失败」，而是**守把「脏」当成了单一态**：`reason=dirty-working-tree` 无法区分「盘上有 develop 缺失的信息」与「盘上就是 develop 已有的字节」，后者会把双向同步冻到某个写者偶然把它提交掉为止（实测 13 分钟 / 16 条 ff-error）。修法落在既有守卫内（⛔ 无第二套同步、⛔ 不新建产出者、⛔ 不手写载体）。

## AC

- [x] 判别 + 解冻：`git -C /data/home/yale/work/quay status --porcelain tasks/gap-meta-report-refresh-routine.md` 清空后，`git -C /data/home/yale/work/quay merge --ff-only develop` 成功且 `git -C /data/home/yale/work/quay rev-list --count HEAD..develop` = 0，其后 `.quay/doc-develop-sync.jsonl` 不再新增 `doc-develop-sync-ff-error` 或 `developToDoc:"error"`；若清空后仍非快进 ⇒ 本项不得记通过，须按新读数重写清单。清理必须无损（该文件盘上内容不含 develop 缺失的信息），并把命令与前后 `git show develop:tasks/gap-meta-report-refresh-routine.md` 的对照一并留下。
      实测（20:34:17Z）：`status --porcelain tasks/gap-meta-report-refresh-routine.md` ⇒ 空；`rev-parse HEAD` = `rev-parse develop` = `beaabae20`，`rev-list --count HEAD..develop` = 0 ⇒ `merge --ff-only` 是 no-op 快进（20:36:15Z 复查：HEAD = develop = `af0c683b`、计数仍 0）。无损对照与前后 blob 见上节「假说的判别结果」。⛔ 声明边界：**解冻不是本任务做的**——它由 20:13:42Z 的那次提交 + 同轮语义兜底完成（环境里已发生），本项记录的是可复跑的读数与它确实解冻，不是「我清理了」。
- [x] 防复发（机制侧，⛔ 不新建并行同步）：`plugin/test/driver-filters.test.mjs` 新增一条臂 —— 工作树里一个已跟踪的任务/文档文件脏、且其内容已被入站 develop 提交 supersede 时，双向同步必须收敛（`developToDoc` 不再是 error），而不是无限期停在 `take-develop-refused`；同臂保留负控制：一个含 develop 没有的独有内容的脏 doc 文件仍必须拒绝（`reason=dirty-working-tree`）。`node --test plugin/test/driver-filters.test.mjs` 全绿，且把修复去掉时新臂变红（附变异读数）。
      `node --test plugin/test/driver-filters.test.mjs` ⇒ tests 116 / pass 116 / fail 0。新增 6 臂：终局解正控 / 终局解负控制 / 兄弟实例（文档面之外的 develop-equal 脏文件仍拒绝）/ ff 正控 / ff 负控制 / 混合脏态正控 / 纯函数三态（`partitionTrackedDirt`）。机制只有一处：`partitionTrackedDirt`（doc 面 + `git diff --quiet develop --` 逐字节相等 ⇒ superseded；其余 ⇒ blocking；读不懂 ⇒ unreadable 独立取值），被既有 `takeDevelopDiscardingDoc` 与既有 `syncDevelopToDoc` 的 ff 半各调用一次。变异读数：M1（守卫退回 `dirt.trackedDirty.length > 0`）⇒ 1 fail（终局解正控臂）；M2（`if (false)` 关掉 ff 半的复归）⇒ 2 fail（ff 正控 + 混合脏态臂）；M3（把内容判别瞎掉，独有内容也当 superseded）⇒ 8 fail（含两条新负控制、混合臂与 3 条既存脏树拒绝臂）。scoped 门 `scripts/test.sh --for-task gap-ac991-report-refresh-producer-not-on-production-surface --allow-thin` ⇒ exit 0。
- [x] 活机制读数取自生产面而非 worktree：`test -f plugin/scripts/report-refresh-routine.ts && grep -q reportRefresh plugin/scripts/quality-gate-driver.ts` 成立，且 `.quay/anchor.log` 里 `quality-gate-driver: report-refresh 例程已装配（enabled` 至少 1 行（今天 0 行）；同轮 AC-991 判据 exit 0，`refreshIntervalMinutes` 仍为 720、`generatedAt` 在 2× 窗口内。
      实测（20:34–20:35Z，主检出 = 生产面）：`report-refresh-routine.ts` PRESENT；`grep -c reportRefresh plugin/scripts/quality-gate-driver.ts` = 11；`.quay/anchor.log` 第 112533 行 = `quality-gate-driver: report-refresh 例程已装配（enabled, interval=720m…`（1 行）；AC-991 判据 exit 0 ⇒ `{"ageMinutes":64.3,"intervalMinutes":720}`（20:34:04Z），2× 窗口开到 2026-12-17T19:29:46Z。⛔ 声明边界：这三条由锚点重载 + 已落地的产出者产生，不是本任务制造的读数；本项记录「活机制读数现在成立、可复跑」及复跑命令原文。

## DoD

- [x] 上面的判据实跑通过，且判据本身能取假（把清理或修复任一半去掉时会红）
      取假读数见 AC2 的 M1/M2/M3；「清理」那半的可取假性由同一判别器的负方向给出——M3 让独有内容与 develop 字节同形时 8 条臂变红，说明本判据在「盘上确有独有内容」时**不会**给出收敛（即 AC1/AC3 那三条读数不是恒真字面量）。AC1/AC3 是生产面读数，各自附了可复跑命令与时间戳。
- [x] 结论若是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制；⛔ 不手写载体、不靠人记得清理
      修的是既有守卫：`plugin/scripts/driver-filters.ts` 的 `takeDevelopDiscardingDoc`（工作树守卫的成因判别）与 `syncDevelopToDoc`（ff 半的复归动作），二者共用一个新增纯函数 `partitionTrackedDirt`。⛔ 无第二条同步通道、⛔ 无新增守护进程/例程、⛔ 无人工清理步骤（复归自动发生，且只有「字节已证明 == develop」的路径会被覆盖）。
- [x] 人 2026-11-06 对 `takeDevelopDiscardingDoc`「工作树不干净即有意拒绝」的裁定逐字保留（负控制为证）
      保留证据：`reason` 字符串、`doc-develop-sync-semantic-take-develop-refused` 事件、`offendingPaths` 语义与「拒绝 ⇒ 原样不动、⛔ 不 reset」的形态逐字未改；负控制两条（终局解半 + ff 半）证明含独有内容的脏 doc 文件仍被拒绝且内容存活，兄弟实例再证明文档面之外的代码脏文件即使 develop-equal 也仍被拒绝（豁免面 = DOC_SURFACES，不扩到代码树）。范围说明：裁定保护的对象是「reset 会静默丢掉的状态」；字节已等于 develop 的脏文件不构成状态丢失（`reset --hard develop` 写回同一份字节），故不入其保护范围——AC2 的两条臂正是这条边界的两侧。

## Dark axis (ADR-007)

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0（本任务 worktree 实测，棘轮 PASS：`import-graph-check.ts --root <worktree>` exit 0；本改动只在一个模块内新增一个判定函数并由既有两处调用，未新增或移动任何模块依赖边）

## Touches

- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `tasks/gap-ac991-report-refresh-producer-not-on-production-surface.md`
