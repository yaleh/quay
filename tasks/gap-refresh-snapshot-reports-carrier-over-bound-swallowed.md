---
id: gap-refresh-snapshot-reports-carrier-over-bound-swallowed
title: .quay/reports 进了 worktree 快照(5.0 GB > 512 MiB 上限 9.3 倍)，报警持续打出却被 test.sh
  降级为 WARNING
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Proposal

`refresh-worktree-quay.sh` 把主仓 `.quay/` 快照进每个 worktree，其排除声明 `REFRESH_SNAPSHOT_EXCLUDE` 与上限 `REFRESH_SNAPSHOT_MAX_BYTES=512MiB` 由已 done 任务 `gap-worktree-quay-snapshot-copies-multi-gb-ledgers`（2026-11-06）落地，当时生产读数从 4,130,948,895 B 降到 83,229,731 B。**该读数今天已回退**：worktree 的 `.quay` 实测 4587 / 9035 / 4810 MiB（三个样本），即上限的 9–17 倍。

三条经核验的成因：
1. **新载体自动进快照**：`reports/` 载体 2026-12-23 才引入（commit 8047248d2 `report: extract the four run carriers into report/run-store/`），脚本头自述语义是「a new carrier is copied automatically — the declaration only names what a snapshot must NOT carry」，于是它一出现就进了每一个 worktree 快照。它不是 worktree 自产：worktree 的 `reports/runs` 目录是主仓的精确子集（worktree 独有 run 数 = 0）。
2. **报警是活的，但被调用点吞掉**：真实 fan-in 日志里有 `refresh-worktree-quay: SNAPSHOT OVER BOUND — 5007179225 bytes > REFRESH_SNAPSHOT_MAX_BYTES=536870912`，这样的日志共 20 个。唯一调用点 `scripts/test.sh` 写作 `bash ... refresh-worktree-quay.sh "${repo_root}" || echo "scripts/test.sh: WARNING — refresh-worktree-quay.sh failed (exit $?); ..."`：超界（exit 3）与「刷新根本没跑起来」共用同一个被降级为日志行的分支 ⇒ 机制在工作、信号不产生任何后果。
3. **同一策略有第二个站点**：`packages/quay/src/goal-preview.ts` 的 `PREVIEW_SNAPSHOT_SKIP_DIRS` 自称「the same set `refresh-worktree-quay.sh` excludes」，只列 4 个目录、不含 reports。goal 侧 worktree 同样中招（`goal-GOAL-926` 实测 9035 MiB）。

量化口径（本轮实测，⛔ 证据一律用 allocated `%b`×512，与 `quota -v` 的 1K blocks 同口径）：worktree 侧唯一 inode 占用 = `reports/runs`+`reports/snapshots` **4.52 GiB**（这是 prune 能释放的量）；`reports/model-shards` **0.39 GiB** 由 `!` 保留、**不属于节省**；all-reports 合计 4.90 GiB。主仓 `.quay/reports` 独占 4.31 GiB 且与 worktree **零共享 inode**，是另一笔可叠加的节省、不计入本任务。本机 XFS 用户配额对 reflink 副本**按满额计费**（受控实验：200 MiB 文件 reflink +204,800 KiB / hardlink +0），⇒ reflink 不省配额，只有 hardlink/不复制省。

落地顺序（写入本任务并成为 DoD 的一部分）：**AC1 + AC3 先落**（停漏 + 清存量），**AC4 同任务但作为第二个提交**，其提交说明必须写明「闸门生效前 14 个 worktree 已通过 AC3 达标」——今天有 14/26 个 worktree 处于超界态，硬闸与排他同批上会制造一批假红。

## Contract

measure   snapshot_bytes = `du -sb <worktree>/.quay | cut -f1` 的 bytes 数字
measure   over_bound_bytes = `grep -h 'SNAPSHOT OVER BOUND' <fan-in-log> | tail -1` 的 bytes 数字
measure   reports_unique = `cd /data/home/yale/work && find quay/.quay/reports/runs quay/.quay/reports/snapshots quay-worktrees/*/.quay/reports/runs quay-worktrees/*/.quay/reports/snapshots -xdev -type f -printf '%i|%b|%p\n' | awk -F'|' '{s[$1]=$2*512; if($3 ~ /^quay-worktrees\//) w[$1]=1; else m[$1]=1} END{for(i in s) if(!m[i]) t+=s[i]; printf "wt_only=%.2f GiB\n", t/2^30}'` 的 wt_only 数字（scope **仅 runs+snapshots**；model-shards 与 latest.json 不在本量内，见 AC3）
measure   quota_blocks_kib = `quota -v | awk '/vdb/{print $2}'` 的 blocks 数字
band      bound = 536870912
invariant 任何 worktree 的 snapshot_bytes ≤ bound；超界时唯一调用方必须非零退出，⛔ 不是 WARNING
invoke    `bash scripts/test.sh --for-task gap-refresh-snapshot-reports-carrier-over-bound-swallowed`
control   不改排除集、在同一 worktree 上重跑同一条 du 必须读到 > bound（判据能取假）；refresh 因环境不可执行时仍只 WARNING（不许把基础设施故障变成红）
resume    按 AC1+AC3（停漏+清存量）→ AC4（硬闸，第二个提交）分步落；任一步写盘后可续

## Acceptance Criteria

- [ ] AC1 排除声明（源头停漏）：`REFRESH_SNAPSHOT_EXCLUDE` 新增 `reports/runs/**` 与 `reports/snapshots/**`（**无** `!` 前缀 ⇒ 不复制**且**从存量 worktree prune），`reports/model-shards/**` 用 **`!`**（cache 类：不复制、保留各自副本，代价是 worktree 拿不到主仓 resume cache、续跑要重算分片）；`reports/latest.json` 与 `reports/previews/**` **不写进清单**（继续复制）。证据：新 worktree refresh 后 `.quay/reports/` 下 `runs`/`snapshots` 不存在或计数 0，`latest.json` 仍在；并贴 `snapshot_bytes` 改前/改后，样本须含今天 4587 / 9035 / 4810 MiB 中至少一个降到 ≤ `bound`，同时贴 refresh 自报的 `excluded` 计数变化。
- [ ] AC2 反例臂（不许一刀切）：`<worktree>/.quay/reports/latest.json` 修后**仍必须被复制**。两态都要贴：把清单写成 `reports/**` 时本臂必须**失败**（它立刻断掉 `report-refresh-routine.ts` 的 `LATEST_POINTER_REL`；AC-1008 的 `previews/<revisionId>.json` 是潜在断点（立案时主仓与 worktree 均无该目录，但它会被按位置开））；写成 `reports/runs/**` + `reports/snapshots/**` 时必须通过。
- [ ] AC3 存量清理（可数）：既有 worktree 的 `reports/runs` 与 `reports/snapshots` 文件数 → 0；`reports_unique`（scope = runs+snapshots）的 `wt_only` 从 ≈4.52 GiB → ≈0；`quota_blocks_kib` 前后差 ≈4.52 GiB（在全部有 reports 的 worktree 都 prune 完之后取一次，并扣除同期 reaper 删除的 worktree）。⛔ 主仓 4.31 GiB 不计入；⛔ `reports/model-shards` + `latest.json` 的 ≈0.39 GiB 由 `!` 保留，同样不计入节省。证据另需两条：① prune 的删除判据是【worktree 内 ignored 枚举 + glob 匹配】，⛔ 它**不比对主仓** ⇒ 执行前必须先做 census：列出 worktree 中主仓不存在的 runs/snapshots 路径（立案时实测 = **0**），非 0 的路径从删除集排除后再 prune；贴该 census 命令与读数；② sweep 必须逐个在 **idle** worktree 上跑 refresh，正在跑 suite 的等其本轮结束（cp 覆盖会写穿 hardlink，已确认），quota 前后差在全部目标 worktree prune 完之后取。
- [ ] AC4 信号不再被吞（第二个提交）：`scripts/test.sh` 对 refresh 的 **exit 3（超界）**必须判失败/显式红，并与「refresh 不可执行」分道；负控制：refresh 缺失或 exit 2 时仍只 WARNING（否则基础设施故障会变成红）。两态都贴。提交说明写明「闸门生效前 14 个 worktree 已通过 AC3 达标」。
- [ ] AC5 第二站点（硬规则 5b）：对同一策略在全仓 grep，贴命中清单与条数；`packages/quay/src/goal-preview.ts` 的 `PREVIEW_SNAPSHOT_SKIP_DIRS` 必须处理——同批修，或另立任务并在此写明理由。`goal-GOAL-926` 实测 9035 MiB 即为 goal 侧中招的证据。另记一条观察（不要求本任务修）：`coldstart/**/.quay/reports/**` 是嵌套副本树（实测 232 文件 / 11.42 MiB allocated，含 `previews/prev:<sha>.json`），而 `reports/runs/**` 这类相对 `.quay/` 的 glob 覆盖不到嵌套树；若要彻底需另加排除项，本任务只记录、不处理。
- [ ] AC6 口径钉死（防止后人再误算）：把 reflink/quota 判据落进测试或文档——64 MiB 版本、退出码 0 = 「reflink 满额计费、hardlink≈0」；并在脚本注释里钉死「体积门用 du = 上界；`quota -v` blocks = 直接量；⛔ 不得用 reflink 折扣报节省」。
- [ ] AC7 Touches 注记语义显式化，⛔ 不得静默丢路径（硬规则 5b：同一处缺陷成簇）：用真解析器做全仓 census（`parseTouchEntries`，⛔ 不用正则），贴基线——立案实测 1755 个文件 / 10021 条条目中 **89 条解析不掉** = ①**64 条「路径 + 尾随注记」**（注记起始符：中文「或…」61 条、横线注记 3 条；涉及 50 个文件）+ ②**25 条非路径散文条目**（14 个文件）。据此择一并写明理由：(a) 只剥离横线注记；(b) 解析器接受 `A 或 B` 并返回两条候选路径；(c) 把既有 64 条规范化为独立路径。⛔ 只做「剥离」而把「或」后面的备选路径丢掉是**错误修法**（Touches 会少声明一个真实允许触碰的文件）。负控制两态都要贴——两条样本文件均真实存在且有历史（221 / 62 个提交），instrument 现报 `landed=0`，恰好证明注记被并入了路径：① `plugin/scripts/capability-catalog-declarations.json — 仅当…`（横线型，在 done 任务 `gap-worktree-quay-snapshot-copies-multi-gb-ledgers` 的 Touches 里）；② `plugin/scripts/slot-refill.ts 或派发脚本`（「或」型，在任务 `gap-b3-arbitration-inflight-vs-backlog` 的 Touches 里）。修后二者都必须 `landed>0`，且「或」型的**两条候选路径都不得丢失**（保留两条或显式报错，不许静默留一）。既有 `stripTouchAnnotation` 规则不得回归（裸路径、`path (new)` 括号注释、反引号残尾），`plugin/test/touches-parser-*.test.mjs` 保持绿。②的 25 条散文条目**不要求本任务修**，但必须在证据里列出清单并注明归属（另立或接受）。

## Definition of Done

- AC1–AC7 全部满足，每条带可复现读数；AC1/AC3 先落，AC4 作为第二个提交（提交说明含「闸门生效前 14 个 worktree 已通过 AC3 达标」）。
- 真实生产读数：一次真实 fan-in suite 日志里不再出现 `SNAPSHOT OVER BOUND`；至少一个真实 worktree 的 `snapshot_bytes` ≤ `bound`，贴改前/改后数字（⛔ 只贴 fixture 数字不算）。
- 节省一律用 `quota_blocks_kib` 报，并注明扣除了同期 reaper 删除的 worktree；⛔ 不得用 du 或 reflink 口径报节省。
- 主仓 `.quay/reports` 的 retention（保留最近 N 份 runs/snapshots）是**另立任务**，不在本次节省内，且必须在任务正文里点名这条边界。
- 项目自身闸门：`--for-task` scoped 门 + 全量 suite 绿；`plugin/test/refresh-worktree-quay.test.mjs` 保持绿（它往 `REFRESH_SNAPSHOT_EXCLUDE` 注入条目再做行为断言，新增排除项会被它自动交叉校验）。

## Touches

- plugin/scripts/refresh-worktree-quay.sh
- plugin/test/refresh-worktree-quay.test.mjs
- plugin/scripts/touches-parser.ts
- packages/quay/src/domain/touches-annotation.ts
- plugin/test/touches-parser-rules-a.test.mjs
- scripts/test.sh
- packages/quay/src/goal-preview.ts
- tasks/gap-refresh-snapshot-reports-carrier-over-bound-swallowed.md

## Blocker

**2026-12-29T17:32:44.235Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=ready (not done)
- run_id：wk-prod-anchor
- session_id：12e281f0-9163-4119-aecc-fb067572fa91
