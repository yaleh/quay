---
id: gap-refresh-worktree-snapshot-copies-retention-archive
title: refresh-worktree 快照把 retention 的 .quay/archive 也复制进去：758 MiB 超 512 MiB 上限
  ⇒ 声明 archive/** 为 write history（不复制 + prune）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**问题（2026-12-12 实测，主检出 `/data/home/yale/work/quay`）**：`plugin/scripts/refresh-worktree-quay.sh` 的快照口径为 **795,825,786 B（758 MiB）**，超过 `REFRESH_SNAPSHOT_MAX_BYTES = 512 MiB` 上限 **246 MiB** ⇒ 真实 worktree 刷新 exit 3（`SNAPSHOT OVER BOUND`），worktree 的 `.quay/` 快照不再被成功刷新。

**主因（按位置，非关键词）**：快照里有 `.quay/archive/` = **555,735,697 B（530 MiB）**，其中 **519 MB 是 2026-12-07 开启 retention 的切换段**（`meta-driver-round.2026-12-07.jsonl.gz` 445 MB + `verification-round.2026-12-07` 52 MB + `goal-round.2026-12-07` 22 MB）；切换后的每日段只有 0.2–1.7 MB。脚本自己的契约（头注释 “WHAT A SNAPSHOT NEEDS”）写明快照要 current state、**不要** main checkout 的 append-only WRITE HISTORY；`.quay/archive/` 正是 `carrier-retention.ts` 搬入的 write history。

**为什么排除是安全的（三条读数）**：
1. 今天没有任何运行时读取者按位置读 `.quay/archive`：`plugin/scripts` 中只有 `carrier-retention.ts` 自己（`archiveDirFor` / `materializeAllRecords` / 段落迭代）；其余 grep 命中是无关的仓库级 `archive/` 树或 `git archive`。
2. `materializeAllRecords`（唯一能恢复全历史的入口）**无调用者**——`.quay/config.yml:564` 逐字：“materializeAllRecords 已存在但当前无调用者”。
3. 2026-12-07 人已裁定接受 live 窗口读数（`.quay/config.yml:556-564`：verification-round 编号、meta divergence、goal timeSeries、prod-data-audit 均只覆盖 live 尾）。

**修法**：把 `archive/**` 加进 `REFRESH_SNAPSHOT_EXCLUDE`（非 `!` 类 ⇒ 不复制 + 把老 worktree 里的旧副本 prune 掉），并在 `plugin/test/refresh-worktree-quay.test.mjs` 补两条断言臂。⛔ 不抬 `REFRESH_SNAPSHOT_MAX_BYTES`（这个上限刚正确地报警），⛔ 不删除 archive 里的历史段（retention 契约是“搬移、从不删除”），⛔ 不动无关文件。

## Contract

改动的**唯一**代码落点：

1. `plugin/scripts/refresh-worktree-quay.sh`：在 `REFRESH_SNAPSHOT_EXCLUDE` 声明内（`>>> REFRESH_SNAPSHOT_POLICY` 标记块）新增一项 `"archive/**"`，位置放在 `"!deliver-worktree-*"` 之后，并附注释说明：它是 retention 的 write history、快照只要 current state、今天无运行时读取者（`materializeAllRecords` 无调用者）、2026-12-07 人已裁定接受 live 窗口读数、以及本条实测占比（530/758 MiB）。glob 形式与 `"!node-compile-cache/**"` 同族；非 `!` 前缀 ⇒ 同时启用 prune 语义。
2. `plugin/test/refresh-worktree-quay.test.mjs`：
   - `makeRepo()` 的主检出 fixture 增加 `<main>/.quay/archive/verification-round.jsonl/x.jsonl.gz`（任意内容，例如 `"archived-history"`）；
   - 新增一条测试臂（测试名含 `archive`）：刷新后 `<wt>/.quay/archive/verification-round.jsonl/x.jsonl.gz` **不存在**；
   - 同一测试臂的 prune 半边：刷新前在 `<wt>/.quay/archive/stale/old.jsonl.gz` 预置旧副本 ⇒ 刷新后该路径 **不存在**。
   测试臂编号用未占用的新号（例如 `AC5 —`），⛔ 不复用既有 `AC1p..AC5p` / `AC1..AC4` 编号。

不变式：除声明里的一项与测试臂外，不改脚本的复制/度量逻辑；不改 bound；不改其它排除项；不改任何生产代码。

## AC

- [ ] AC1（真实读数：改动前后字节）在任务 worktree 上执行**真实**刷新（⛔ 非 `--dry-run`）：`bash plugin/scripts/refresh-worktree-quay.sh <worktree> --root /data/home/yale/work/quay`，断言 exit 0 且 stderr 匹配 `/snapshot-size [0-9]+ bytes \(bound 536870912\) — within bound/`。任务体贴出两个数：①改动前主检出口径 **795825786 B（758 MiB，其中 archive 555735697 B）**；②该次刷新实际打印的 `snapshot-size N`。判据可假：N ≥ 795825786、或 N ≥ 536870912、或 exit≠0 ⇒ 失败。
- [ ] AC2（负控：archive 不被复制）`plugin/test/refresh-worktree-quay.test.mjs` 的 fixture 主检出含 `<main>/.quay/archive/verification-round.jsonl/x.jsonl.gz`；新测试臂断言刷新后 `<wt>/.quay/archive/verification-round.jsonl/x.jsonl.gz` **不存在**。贴出测试名与断言行。
- [ ] AC3（prune 臂：旧副本被删）同一测试臂在刷新前于 `<wt>/.quay/archive/stale/old.jsonl.gz` 预置旧副本，刷新后断言该路径 **不存在**（非 `!` 类的第二语义：prune）。贴出测试名与断言行。
- [ ] AC4（回归）`node --test plugin/test/refresh-worktree-quay.test.mjs` exit 0；贴出 `tests/pass/fail`。
- [ ] AC5（位置判据：全历史入口仍无调用者）按位置（不是关键词）枚举 `materializeAllRecords` 的每一处命中：`grep -rn 'materializeAllRecords' plugin packages scripts --include='*.ts' --include='*.mjs' --include='*.sh'`，断言**非测试、非 `plugin/scripts/carrier-retention.ts` 自身定义/注释**的命中数为 0；贴出全部命中行。判据可假：将来有读者开始依赖 archive ⇒ 命中数变化，本排除必须在同一提交里改走显式主检出读取或 materialize。

## DoD

- AC1–AC5 全绿；`bash scripts/test.sh --for-task gap-refresh-worktree-snapshot-copies-retention-archive --allow-thin` exit 0。
- 全量 `bash scripts/test.sh` 绿（由机械 fan-in 验证）。
- 改动只落在 Touches 列出的三个文件：`git diff --name-only <base>...HEAD` 逐字贴出。
- 真实读数（AC1）来自生产主检出的 archive（主检出 `/data/home/yale/work/quay`），⛔ 不是 fixture 回显；fixture 与单测是必要不充分（DIR-026 Reading A）。

## Touches

- plugin/scripts/refresh-worktree-quay.sh
- plugin/test/refresh-worktree-quay.test.mjs
- tasks/gap-refresh-worktree-snapshot-copies-retention-archive.md