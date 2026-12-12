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

measure snapshot-size = `bash plugin/scripts/refresh-worktree-quay.sh <worktree> --root /data/home/yale/work/quay` 的 stderr 行 `snapshot-size N bytes (bound 536870912)` 中取字段 N
band snapshot-size = N < 536870912 字节（512 MiB 上限），且相对改动前 795825786 字节必须下降
invariant archive-in-snapshot = `.quay/archive/**` 不进复制集；且非 `!` 类声明使 worktree 里的旧 `.quay/archive` 副本在下次 refresh 时被 prune
invoke `node --test plugin/test/refresh-worktree-quay.test.mjs`
control 把 `"archive/**"` 临时从 `REFRESH_SNAPSHOT_EXCLUDE` 移除 ⇒ fixture 臂转红（archive 被复制、旧副本未被 prune）；还原后转绿
resume n/a: 本任务不改变任何 driver/轮次续跑状态；失败按 fan-in 常规路径重派

## AC

- [x] AC1（真实读数：改动前后字节）在任务 worktree 上执行**真实**刷新（⛔ 非 `--dry-run`）：`bash plugin/scripts/refresh-worktree-quay.sh <worktree> --root /data/home/yale/work/quay`，断言 exit 0 且 stderr 匹配 `/snapshot-size [0-9]+ bytes \(bound 536870912\) — within bound/`。任务体贴出两个数：①改动前主检出口径 **795825786 B（758 MiB，其中 archive 555735697 B）**；②该次刷新实际打印的 `snapshot-size N`。判据可假：N ≥ 795825786、或 N ≥ 536870912、或 exit≠0 ⇒ 失败。
      **实测（2026-12-12，任务 worktree `/home/yale/work/quay-worktrees/gap-refresh-worktree-snapshot-copies-retention-archive`，`--root /data/home/yale/work/quay`，非 dry-run）**：①改动前 795825786 B（758 MiB；其中 `.quay/archive` = du -sb 实测 **555735697 B**，本机按脚本口径复算 795851827 B，差值为生产读数之后的 live 漂移）；②该次刷新 exit 0，stderr：`snapshot-size 227667345 bytes (bound 536870912) — within bound`。227667345 < 795825786 ∧ < 536870912 ∧ exit=0 ⇒ 判据为真。
- [x] AC2（负控：archive 不被复制）`plugin/test/refresh-worktree-quay.test.mjs` 的 fixture 主检出含 `<main>/.quay/archive/verification-round.jsonl/x.jsonl.gz`；新测试臂断言刷新后 `<wt>/.quay/archive/verification-round.jsonl/x.jsonl.gz` **不存在**。贴出测试名与断言行。
      测试名：`AC5 — archive/** (retention write history) is not copied into the snapshot, and a stale worktree copy is pruned`。
      fixture：`fs.mkdirSync(path.join(main, ".quay", "archive", "verification-round.jsonl"), { recursive: true }); fs.writeFileSync(path.join(main, ".quay", "archive", "verification-round.jsonl", "x.jsonl.gz"), "archived-history", "utf8");`
      断言行（第 1 条）：`assert.ok(!fs.existsSync(archived), "main's `.quay/archive/` (retention write history) must NOT be copied into the snapshot");`，其中 `const archived = path.join(wt, ".quay", "archive", "verification-round.jsonl", "x.jsonl.gz");`。实测输出：`# AC5 two-state: main-archive-present=false · stale-worktree-copy-present=false · current-state-present=true`。
- [x] AC3（prune 臂：旧副本被删）同一测试臂在刷新前于 `<wt>/.quay/archive/stale/old.jsonl.gz` 预置旧副本，刷新后断言该路径 **不存在**（非 `!` 类的第二语义：prune）。贴出测试名与断言行。
      同一测试臂：`AC5 — archive/** (retention write history) is not copied into the snapshot, and a stale worktree copy is pruned`。
      预置：`const stale = path.join(wt, ".quay", "archive", "stale", "old.jsonl.gz"); fs.mkdirSync(path.dirname(stale), { recursive: true }); fs.writeFileSync(stale, "stale-archived-history\n", "utf8");`
      断言行（第 2 条）：`assert.ok(!fs.existsSync(stale), "a stale `.quay/archive/` copy in the worktree must be PRUNED on refresh");`，并附计数断言 `assert.match(r.stderr, /1 stale pruned/, "the stale archive copy must be counted as pruned");`。实测 `pruned=1`（stderr：`0 stale pruned` 为首次生产刷新读数，测试臂内为 `1 stale pruned`，通过）。
- [x] AC4（回归）`node --test plugin/test/refresh-worktree-quay.test.mjs` exit 0；贴出 `tests/pass/fail`。
      实测（worktree 内）：`ℹ tests 14 · ℹ pass 14 · ℹ fail 0 · ℹ cancelled 0 · ℹ skipped 0 · ℹ todo 0`，exit 0；新增臂 `✔ AC5 — archive/** (retention write history) is not copied into the snapshot, and a stale worktree copy is pruned (56.659038ms)`。
- [x] AC5（位置判据：全历史入口仍无调用者）按位置（不是关键词）枚举 `materializeAllRecords` 的每一处命中：`grep -rn 'materializeAllRecords' plugin packages scripts --include='*.ts' --include='*.mjs' --include='*.sh'`，断言**非测试、非 `plugin/scripts/carrier-retention.ts` 自身定义/注释**的命中数为 0；贴出全部命中行。判据可假：将来有读者开始依赖 archive ⇒ 命中数变化，本排除必须在同一提交里改走显式主检出读取或 materialize。
      实测全部 8 行命中：
      `plugin/scripts/carrier-retention.ts:24:// 3. READ-THROUGH: `materializeAllRecords` re-concatenates the full history into one file so an`
      `plugin/scripts/carrier-retention.ts:776: * ⛔ In-memory by design for small/medium carriers; use `materializeAllRecords` for a carrier whose`
      `plugin/scripts/carrier-retention.ts:809:export async function materializeAllRecords(livePath: string, destPath: string): Promise<{ path: string; bytes: number; segments: number }> {`
      `plugin/test/carrier-retention.test.mjs:33:  materializeAllRecords,`
      `plugin/test/carrier-retention.test.mjs:105:  await materializeAllRecords(carrierPath(srcRoot, carrier), path.join(dst, ".quay", carrier));`
      `plugin/test/carrier-retention.test.mjs:224:test("AC2d: readAllRecords / materializeAllRecords return the same records as the pre-archive file", async () => {`
      `plugin/test/carrier-retention.test.mjs:239:  const m = await materializeAllRecords(livePath, path.join(dst, ".quay", carrier));`
      `plugin/test/carrier-retention.test.mjs:244:    "materializeAllRecords must be byte-equivalent to the pre-archive carrier",`
      非测试、非 `carrier-retention.ts` 自身定义/注释的命中数：**0**（`grep -v '^plugin/test/' | grep -v '^plugin/scripts/carrier-retention.ts:' | wc -l` ⇒ 0）。

## DoD

- AC1–AC5 全绿；`bash scripts/test.sh --for-task gap-refresh-worktree-snapshot-copies-retention-archive --allow-thin` exit 0。
- 全量 `bash scripts/test.sh` 绿（由机械 fan-in 验证）。
- 改动只落在 Touches 列出的三个文件：`git diff --name-only <base>...HEAD` 逐字贴出。
- 真实读数（AC1）来自生产主检出的 archive（主检出 `/data/home/yale/work/quay`），⛔ 不是 fixture 回显；fixture 与单测是必要不充分（DIR-026 Reading A）。

## Touches

- plugin/scripts/refresh-worktree-quay.sh
- plugin/test/refresh-worktree-quay.test.mjs
- tasks/gap-refresh-worktree-snapshot-copies-retention-archive.md

该轴仍暗,理由:改动仅 refresh-worktree-quay.sh 的排除声明与一条测试臂，不新增或修改任何模块依赖边，L_D/L_G 依赖图读数不受影响。