---
id: gap-ac991-report-refresh-producer-not-on-production-surface
title: AC-991 的绿来自一次 worktree 实跑：report-refresh 产出者只在 develop、生产主检出不装配它，而脏任务文件把
  develop→doc 同步冻住（16 次 ff-error）
status: todo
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

## AC（draft）

- [ ] 判别 + 解冻：`git -C /data/home/yale/work/quay status --porcelain tasks/gap-meta-report-refresh-routine.md` 清空后，`git -C /data/home/yale/work/quay merge --ff-only develop` 成功且 `git -C /data/home/yale/work/quay rev-list --count HEAD..develop` = 0，其后 `.quay/doc-develop-sync.jsonl` 不再新增 `doc-develop-sync-ff-error` 或 `developToDoc:"error"`；若清空后仍非快进 ⇒ 本项不得记通过，须按新读数重写清单。清理必须无损（该文件盘上内容不含 develop 缺失的信息），并把命令与前后 `git show develop:tasks/gap-meta-report-refresh-routine.md` 的对照一并留下。
- [ ] 防复发（机制侧，⛔ 不新建并行同步）：`plugin/test/driver-filters.test.mjs` 新增一条臂 —— 工作树里一个已跟踪的任务/文档文件脏、且其内容已被入站 develop 提交 supersede 时，双向同步必须收敛（`developToDoc` 不再是 error），而不是无限期停在 `take-develop-refused`；同臂保留负控制：一个含 develop 没有的独有内容的脏 doc 文件仍必须拒绝（`reason=dirty-working-tree`）。`node --test plugin/test/driver-filters.test.mjs` 全绿，且把修复去掉时新臂变红（附变异读数）。
- [ ] 活机制读数取自生产面而非 worktree：`test -f plugin/scripts/report-refresh-routine.ts && grep -q reportRefresh plugin/scripts/quality-gate-driver.ts` 成立，且 `.quay/anchor.log` 里 `quality-gate-driver: report-refresh 例程已装配（enabled` 至少 1 行（今天 0 行）；同轮 AC-991 判据 exit 0，`refreshIntervalMinutes` 仍为 720、`generatedAt` 在 2× 窗口内。

## DoD（draft）

- [ ] 上面的判据实跑通过，且判据本身能取假（把清理或修复任一半去掉时会红）
- [ ] 结论若是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制；⛔ 不手写载体、不靠人记得清理
- [ ] 人 2026-11-06 对 `takeDevelopDiscardingDoc`「工作树不干净即有意拒绝」的裁定逐字保留（负控制为证）

## Touches

- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `tasks/gap-ac991-report-refresh-producer-not-on-production-surface.md`