---
id: gap-meta-call-sync-promotion-c-quote-doc-develop-todo
title: sync/promotion 互锁已无机器出路：C-quote 假阳性冻结 doc→develop，而每个修复任务又因同一冻结停在
  todo——由人选定破环路径
status: ready
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-sync-promotion-c-quote-doc-develop-todo.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
doc→develop 从 2026-12-06T22:48Z 起被 `discardedTouchedPaths` 的 git C-quote 假阳性拒绝（该函数用未加 `-c core.quotePath=false` 的 `git log --name-only`，`goals/*.md` 的中文名以带引号+八进制转义返回，`isDiscardableSurfacePath` 遂判其非 doc 路径），develop 因此持续落后主检出；promotion 的 `judgeBodyFreshness` 继而把只存在于写面的新任务体判 `stale-suspected`、不派 fix worker ⇒ `gap-meta-discardedtouchedpaths` 与 `gap-meta-judgebodyfreshness` 永久停在 todo，meta-driver 任何 autoDrive 新任务同样死在这一步。用哪条路径破环？

**要人裁决的是什么**：sync/promotion 互锁已无机器出路：C-quote 假阳性冻结 doc→develop，而每个修复任务又因同一冻结停在 todo——由人选定破环路径
**选项与代价**：A. 人在共享检出的 `plugin/scripts/driver-filters.ts` 给 `discardedTouchedPaths` 的 git 调用加 `-c core.quotePath=false`（并给同文件 `lsTreeDir`/porcelain 一并扫一遍）——下一 tick 即解冻，可逆、最便宜；代价是绕过 suite 与 fan-in 门禁，与「用机件不手搓」纪律相抵。B. 人把 `gap-meta-judgebodyfreshness`（或 `gap-meta-discardedtouchedpaths`）手工 todo→ready，让 worker 走 fan-in 落地——尊重管线、可逆；代价是 worker 须在仍冻结的树上成功，且判据修好前其余任务仍不流动。C. 人手工把主检出一次性对齐 develop（`git reset --hard develop`，即 take-develop 的既定终态、被 C-quote 假阳性挡住的那一步）——立即解冻全部任务；代价是丢弃 author 独有的一批 doc 提交（`git rev-list --count develop..author` 非零，含 GOAL/AC 台账写入），除 reflog 外无痕，而可弃性守卫此刻正因误判无法替人作证这次丢弃是安全的。D. 继续等——同形读数已连续 9 轮，等于选择「冻结持续」。
**为什么机器不能自决**：机器不能自决：① meta-driver 本轮只读不写，没有编辑共享检出的通道；② autoDrive 会落一条任务，而它和所有新任务一样被判 `stale-suspected`（promotion 轮的 fixes 里这些 id 逐条 `bodyNotEvaluated=true freshness=stale-suspected`）——修复通道本身被待修的缺陷冻住，再立案只是制造第四条停滞任务；③ 三条出路要么手改共享检出代码、要么丢弃 author 独有提交，正是人 2026-11-06 裁定里点名「由 meta-driver 读数承载升级」后的落点。触发读数：`syncHealth.lastDocToDevelop=refused`、`notFfBehind=80`、`semanticBegin=40`/`semanticConflict=40`/`semanticResolved=0`；且 `criteria` 里 AC-952（status=draft，故不进 divergences）的 criterion 正报 `goal-filed work never became dispatchable`，列出 4 个从未离开 todo 的 goal-filed 任务。
**若机器自行选错，什么难以撤销**：选 C 会把 author 独有的 doc 提交（含 GOAL/AC 台账写入）从数据面抹掉，除 reflog 外无痕——而可弃性守卫此刻因 C-quote 误判无法替人作证这次丢弃是否安全（它把本可弃的 `goals/*.md` 判成不可弃，方向恰好相反，所以「守卫没拦」不等于「丢的是安全的」）。选 A/B 可逆，但必须接受冻结期内生产继续跑旧代码。
**实测依据**：`syncHealth.lastDocToDevelop` = "refused"（meta-driver 机械采集于 2026-12-07T02:10:05Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `CLAUDE.md`：「不永久 wedge（每 tick 重试、清理后自愈），但冻结期间不算「成功」」
- `tasks/gap-meta-judgebodyfreshness.md`：「a closed loop in which the fix for the freeze is frozen by the freeze」

## 人的裁定

（2026-12-07（本地时间），人；由 manager 会话按人口述执行并回填读数。）

**裁定：采用「最小可逆修复 + 已同步」——先清掉 merge 阶段的「未跟踪文件挡路」阻塞，让既有的语义合并（非丢弃式）自行成功并完成同步。⛔ 不采用选项 A（手改共享检出代码）、⛔ 不采用选项 B（手工 todo→ready 走 fan-in）、⛔ 不采用选项 C（`git reset --hard develop` 丢弃 author 独有提交）、⛔ 不采用选项 D（继续等）。**

执行与读数（全部实测，2026-12-07T02:40–02:48Z）：

1. 挡路物 = `.quay/anchor-exit-2026-12-04.json` 与 `.quay/anchor-exit-2026-12-04.evidence.txt`：在主检出是未跟踪副本，在 `develop` 树里已是已跟踪 blob；三方 sha256 一致（磁盘 = develop blob = 仓库外备份 `/data/home/yale/work/.quay-anchor-exit-backup/`）⇒ 删除可逆，备份后删除。
2. 另清掉一个残留 `MERGE_HEAD`：02:40:03 那次 merge 完成树合并但未提交、`merge --abort` 未生效；不清则下一轮 merge 直接以「You have not concluded your merge」失败。`git merge --abort` ⇒ exit 0。
3. 解冻结果：02:41:41Z 出现 `doc-develop-sync-semantic-resolved` 与 `docToDevelop:true`；`develop..author` = `author..develop` = 0（两端同为 `a67c04929`）；派发池 1 → 15；02:47:52Z 起有 worker 在飞（`gap-goal-ring-round-never-completes-under-flat-watchdog`，worker pid 3538127）。
4. 选项 C 的代价**未发生**：author 独有的 doc 提交未被丢弃，随 `-X theirs` 合并进入 develop。
5. 与选项 A 的关系：本次**没有**手改 `plugin/scripts/driver-filters.ts`。C-quote 假阳性已在 `e561bc2ca`（任务 `gap-meta-discardedtouchedpaths`，status done）修复并落地；本任务读到的 `refused` 是**生产仍在运行落后 255 提交的主检出旧代码**所致的陈旧读数。同步后同一生产纯函数判据实跑：`{"doc":"disposable","code":"non-doc-paths"}`（EXIT=0）。
6. 后续工作：C-quote 修复**不另立新任务**——已作为 `gap-meta-discardedtouchedpaths`（done）存在且判据在当前树上实跑为绿，重复立案违反去重纪律。

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `plugin/scripts/driver-filters.ts`
- `plugin/scripts/ready-pool-check.ts`
- `tasks/gap-meta-call-sync-promotion-c-quote-doc-develop-todo.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：条件已消失，按「已完成/不需要」关闭。**

- 该任务自身的 `## 人的裁定`（2026-12-07）已执行并回填：`docToDevelop:true`、`develop..author = author..develop = 0`、选项 C 的丢弃未发生；C-quote 修复由 `gap-meta-discardedtouchedpaths`（done）落地。
- 今天复核：`git rev-list --count develop..author` = 0，`author..develop` = 0 ⇒ 冻结不再存在。
- 落败立场（DoD 2）：「sync/promotion 互锁仍无机器出路」已被 12-07 的执行读数推翻。

（本段取代 2026-12-07 的 `## 人的裁定` 作为终态处置。）

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并勾选既有判据，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。