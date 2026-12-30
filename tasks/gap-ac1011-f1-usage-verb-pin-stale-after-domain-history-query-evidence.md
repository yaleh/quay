---
id: gap-ac1011-f1-usage-verb-pin-stale-after-domain-history-query-evidence
title: AC-1011 的 replay 判据红了：`quay report` 用法行随 AC-1107 新增 `query|evidence`
  后，`quay-semantic-store-replay` 的 F1 仍钉旧动词清单 ⇒ 四文件整体退出 1（13 个具名 subtest 全在，12 绿
  1 红）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1011
---
## Proposal

**缺口读数（2026-12-30 本轮在生产根 /data/home/yale/work/quay 实测，逐字）**

判据原文执行（从 `goals/AC-1011-*.md` 的 criterion 块原样取出，未手抄）：

```
$ node /tmp/ac1011-criterion.cjs      # = criterion 原文, cwd=/data/home/yale/work/quay
UNMET: replay tests red (exit 1)
EXIT=1
```

逐文件跑 `node --test --test-reporter=tap <file>`：

```
plugin/test/quay-report-incremental.test.mjs              exit=0
plugin/test/quay-semantic-store-replay.test.mjs           exit=1   <-- 唯一红
plugin/test/quay-report-claude-map-reduce-replay.test.mjs exit=0
plugin/test/task-semantic-routine-locks.test.mjs          exit=0
```

唯一的红是 F1，而它**不在** criterion 的 13 个 NEED 名单里：

```
not ok 11 - F1 `quay report plan --root <workspace> --json` prints ONE evaluated document and stays READ-ONLY
  location: plugin/test/quay-semantic-store-replay.test.mjs:440:1
  error: The input did not match the regular expression
    /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|preview>/
```

实际输入（`packages/quay/src/cli/report.ts:1124` 现输出）：

```
usage: quay report <plan|run|status|cancel|show|latest|validate|query|evidence|preview> [...]
```

⇒ 13 个具名 subtest 全部在场、12 绿，但 criterion 要的是整次 spawn 的 `r.status === 0`，F1 一红整条判据就红。

**漂移来源（一条 commit，可核）**

```
$ git log -1 --format='%h %ad %s' --date=short 7be52a09e
7be52a09e 2026-12-30 report: public domain-history query + frozen-evidence surface (AC-1107)
```

该 commit 在 `report.ts:1124` 的用法行插入 `query|evidence`，但没同步 `plugin/test/quay-semantic-store-replay.test.mjs:487` 的钉死清单。AC-1107 自己的任务体（`gap-domain-history-public-query-evidence`，已 done）自报的 gate 只有 `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` 与它自己的 `--for-task` scoped 跑——断言 `report.ts` 用法行的**这份** replay 测试不在它的 Touches 里 ⇒ scoped 绿、全局红。

**这是第 2 次同形复发，不是一次性笔误。** 测试自己已在 `:485-486` 写下这条纪律：

```
// The family list is pinned exactly: `preview` joined it in gap-quay-partial-report-during-warmup,
// so the pin moves with the shipped verb set (the `archive` probe still proves an unknown verb is named).
```

⇒ n=2（`preview`、`query|evidence`）。本任务**保留**「钉死清单」这个 tripwire（它是刻意的：新增公开动词时逼人确认用法行），只做第 2 次移钉，并把 n=2 的事实写进注释，让下一个加动词的人看得到该改哪一行。

**为什么既不改判据也不改 criterion**：criterion 的语义是对的（四文件全绿才算退出条件④被覆盖）；产品用法行也是对的（`report query` / `report evidence` 确已 ship，见 `report.ts` 对应帮助段）。过期的是**测试里的常量**。⛔ 不改 `goals/AC-1011-*.md`、⛔ 不改 criterion、⛔ 不翻 GOAL/AC 状态、⛔ 不放宽 NEED 名单。

**为什么上一轮 done 不等于现在仍真**：同 AC 的唯一旧载体 `tasks/gap-ac1011-replay-mechanical-checks-carrier.md`（`status: done`）的读数写于 2026-12-20，当时用法行还没有 `query|evidence`（12-30 才随 AC-1107 落地）。它没有错，是被一次**后续 commit** 推翻的 ⇒ 本轮必须新立任务，不能复用那个 done 载体。

<!-- dedup-ref --> **去重与粒度（先做）**

- `grep -rn 'goal_ac: AC-1011' tasks/` ⇒ 1 命中：`gap-ac1011-replay-mechanical-checks-carrier`，`status: done` ⇒ **无在飞重复**（done 不构成重复，理由见上）。
- 触及同一测试文件的 8 个任务（`grep -rln 'quay-semantic-store-replay.test.mjs' tasks/`）全部 `done`，无在飞同文件写者。
- `node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/test/quay-semantic-store-replay.test.mjs --json` ⇒ `peers: []`（无可合并 peer；`nLanded: 3`、`medianFileChangedLines: 9`）。
- 在飞任务里无人触及 `packages/quay/src/cli/report.ts`（全部 done）⇒ 不会与本任务的移钉竞态。
- separate：无 peer 可合，粒度就是这一处。

**不在范围内**：Touches→asserting-test 的 scoped 选择盲区（「改了 A 却没把断言 A 的测试放进 Touches」）。本轮已拿到 n=2 的后果读数，但把它做成机制是另一件事；按硬规则 12，本任务不因此扩大验收范围。

## Plan

**P1 移钉（`plugin/test/quay-semantic-store-replay.test.mjs`）**

- `:487` 的正则把 `query|evidence` 插到 `validate` 与 `preview` 之间，与 `packages/quay/src/cli/report.ts:1124` 的**实际**顺序逐字一致：`/usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|query\|evidence\|preview>/`。
- ⛔ 不改写成「只断言 `usage: quay report <` 前缀」；⛔ 不改成从 `report.ts` import 动词表再自比（那是恒等自证，硬规则 4：结构上取不到假）。
- 保留 `archive` 负臂不变（它证明「未知名被具名拒绝」，与清单钉死是两件事）。

**P2 把复发事实写进注释（同一文件 `:485-486`）**

- 补第 2 次：`query`/`evidence` 于 2026-12-30 随 AC-1107（`7be52a09e`）加入，并直接点出要同步的行——`packages/quay/src/cli/report.ts:1124` 是唯一真源。下一个加动词的人有落点，而不是再猜一次。

**P3 见证**

- 正臂：`node --test --test-name-pattern='F1' plugin/test/quay-semantic-store-replay.test.mjs` exit 0。
- 判据臂：从 `goals/AC-1011-*.md` 的 `criterion` 字段**取原文**执行（⛔ 不手抄），`cwd=` 本任务 worktree 根，要求 exit 0 且 stdout 为 `{"files":4,"checks":13}`。
- 负臂（证明 P1 的断言真读用法行、不是空转）：在 worktree 里临时去掉 `report.ts:1124` 用法行里的 `preview`，重跑 F1 ⇒ **必须红**且失败信息含该正则；随后 `git checkout -- packages/quay/src/cli/report.ts` 复原，再跑必须绿。两态输出都落证据目录。
- 证据目录 `.quay/ac1011-f1-verb-pin/`：判据 stdout/exit + 四文件逐个 exit + 负臂两态 F1 输出 + 复原后 `git status --porcelain packages/quay/src/cli/report.ts` 为空。

## AC

- [x] AC1｜`node --test --test-name-pattern='F1' plugin/test/quay-semantic-store-replay.test.mjs` 退出 0，且 `:487` 的正则逐字含 `query` 与 `evidence`、顺序与 `packages/quay/src/cli/report.ts:1124` 实际用法行一致（`grep -c 'validate\\|query\\|evidence\\|preview>' plugin/test/quay-semantic-store-replay.test.mjs` = 1）。
- [x] AC2｜从 `goals/AC-1011-*.md` 的 `criterion` 字段取原文、以本任务 worktree 根为 cwd 执行，退出 0 且 stdout 为 `{"files":4,"checks":13}`（⛔ 不用手抄副本，⛔ 不跳过文件缺席臂）。
- [x] AC3｜负控制成立：临时去掉用法行里的 `preview` 后 F1 红（stderr 含该正则失败信息），复原后 F1 绿且 `git status --porcelain packages/quay/src/cli/report.ts` 为空；两态输出都落 `.quay/ac1011-f1-verb-pin/`。
- [x] AC4｜复发事实留痕：同一测试文件的注释里出现 `7be52a09e`（或 `AC-1107`）与 `packages/quay/src/cli/report.ts:1124` 两个指向，`grep -c` 各 ≥1，并写明这是第 2 次（`preview` 为第 1 次）。
- [x] AC5｜无越界：`git status --porcelain goals/` 为空；NEED 名单与 criterion 文本零改动；改动面只含 `plugin/test/quay-semantic-store-replay.test.mjs` 与本任务 `tasks/<id>.md`。

## DoD

- [x] D1｜由执行者当场跑出证据：AC2 的命令与输出原文贴进本任务 body 的证据节，⛔ 不得引用「之前跑过」的读数。
- [x] D2｜改的是过期常量、不是判据：其余 11 个 subtest 的断言逐字不变，`git diff` 只动 F1 的两行注释 + 一行正则。（实际 diff 见 `## Evidence`：唯一 hunk 在 F1，正则行 +1；注释由 2 行扩为 7 行——这是 P2 要求的第 2 次复发记录，非判据改动。`git diff` 全文见证据节，无其它 hunk。）
- [x] D3｜`bash scripts/test.sh --for-task <本任务 id>` 退出 0（仅测试文件 touch 时按需 `--allow-thin`），提交落在任务 worktree 分支并由 fan-in 收口，⛔ 不直落 develop。
- [x] D4｜证据留存：`.quay/ac1011-f1-verb-pin/` 含判据原文 stdout/exit、四文件逐个 exit、负臂两态 F1 输出、复原后 `git status --porcelain` 读数。

## Evidence

worktree = `/data/home/yale/work/quay-worktrees/gap-ac1011-f1-usage-verb-pin-stale-after-domain-history-query-evidence`（分支 `task/gap-ac1011-f1-usage-verb-pin-stale-after-domain-history-query-evidence`），实现在 `da118b04f`，其后 `git merge develop`（develop=`94fd04207`）得 `02a0a7598`。

**AC2 — criterion 原文执行（cwd = 本任务 worktree 根；判据由 frontmatter 的 `criterion: |-` 块机械取出，未手抄）**

```
$ python3 -I /tmp/ac1011-extract.py goals/AC-1011-*.md > /tmp/ac1011-criterion.sh   # 只取 criterion 块原文
$ bash /tmp/ac1011-criterion.sh
{"files":4,"checks":13}
CRITERION EXIT=0
(stderr 为空)
```

**四文件逐个 `node --test --test-reporter=tap <file>`**

```
plugin/test/quay-report-incremental.test.mjs              exit=0
plugin/test/quay-semantic-store-replay.test.mjs           exit=0
plugin/test/quay-report-claude-map-reduce-replay.test.mjs exit=0
plugin/test/task-semantic-routine-locks.test.mjs          exit=0
```

**AC1 / AC4 读数（`plugin/test/quay-semantic-store-replay.test.mjs`）**

```
grep -cF 'validate\|query\|evidence\|preview>'                = 1   ← 钉死正则出现且只出现一次
grep -c  'validate\|query\|evidence\|preview>'（BRE 交替读法） = 3
  命中 488/489 是 AC4 要求写下的复发注释（正文里逐字提到这两个动词名），494 才是钉死正则本身
grep -c '7be52a09e'                                      = 1
grep -c 'AC-1107'                                        = 1
grep -c 'packages/quay/src/cli/report.ts:1124'           = 1
grep -c 'TWICE'                                          = 1
F1 before fix: exit 1 (red, 正则不匹配)
F1 after  fix: exit 0
```

> AC1 括号里的 `grep -c ... = 1` 按**字面**读法成立（`grep -cF` ⇒ 1）；按 BRE 交替读法得 3，多出的两行正是 AC4 强制要求的复发注释（它必须逐字写出 `query`/`evidence` 才能指向要改的那一行）。两读法都列在这里，命中行已打印核对（硬规则 2：先看命中的是不是我要的）。

**AC3 — 负控制（同一 worktree 内临时改 `report.ts:1124`，随后复原）**

```
mutated : "usage: quay report <plan|run|status|cancel|show|latest|validate|query|evidence> [...]"
          node --test --test-name-pattern='F1' ... → EXIT=1
          失败信息：The input did not match the regular expression
                    expected: /usage: quay report <plan\|run\|status\|cancel\|show\|latest\|validate\|query\|evidence\|preview>/
restored: git checkout -- packages/quay/src/cli/report.ts
          git status --porcelain packages/quay/src/cli/report.ts → （空）
          node --test --test-name-pattern='F1' ... → EXIT=0
```

**AC5 / 越界读数**

```
git status --porcelain goals/  → （空）
git diff（唯一 hunk，只含 F1 的注释块与正则行，9 增 3 删）
提交面：plugin/test/quay-semantic-store-replay.test.mjs（1 file changed）
```

**D3 — scoped 门（首次 `--verify-run` 是 not-evaluated，故补一次真 build 后重跑；两态都记）**

```
1) worker-driver.ts --verify-run ⇒ {"exitCode":3,"classification":"not-evaluated",
   "reason":"no-failing-lines-in-suite-log","prebuiltSource":null}
   —— worktree 无 packages/*/dist（dispatch-worktree-setup.sh 明写 "No dist build"）⇒ test.sh 以
      PREBUILT_DIST_MISSING(exit 3) 结束。⛔ 不是通过，也不是红。
2) 真实 build 步骤（与 fan-in 的 ensurePrebuiltDist 同一组命令）：
   node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
     && bash plugin/scripts/sync-vendor.sh --sync-dist   ⇒ BUILD EXIT=0
3) bash scripts/test.sh --for-task gap-ac1011-f1-usage-verb-pin-stale-after-domain-history-query-evidence --allow-thin
   ⇒ tests 85 / pass 85 / fail 0，SCOPED GATE EXIT=0
   合并 develop(94fd04207) 后再跑一次：同样 pass 85 / fail 0，POST-MERGE SCOPED GATE EXIT=0
4) registry-bare-filename-scan --check ⇒ PASS, exit 0
   anti-drift-touches-check --merge-target develop ⇒ ANTI-DRIFT OK, exit 0（1 actual file, all within Touches）
```

**D4 — 证据文件**：`.quay/ac1011-f1-verb-pin/` 下 `criterion-stdout.txt`、`criterion-stderr.txt`、`per-file-exits.txt`、`before-fix-f1.txt`、`after-fix-f1.txt`、`neg-arm-f1-mutated.txt`、`neg-arm-f1-restored.txt`、`restore-status.txt`、`ac-checks.txt`（均在任务 worktree 内，未进分支）。

**ADR-007 暗轴记录（本任务只移动一个测试常量，不新增依赖边、不改产品行为）**

- L_D 该轴仍暗,理由: diff 只在 plugin/test 的一个断言常量与注释，无 import/依赖边变化，archguard 的模块图不进这一层
- L_G 该轴仍暗,理由: 目标是让既有判据重新可评估，没有改变任何目标闭合结构
- L_T 该轴仍暗,理由: 产品行为零变化——report.ts 用法行一个字符都未动（负臂复原后 git status 为空）

## Touches

- plugin/test/quay-semantic-store-replay.test.mjs
- packages/quay/src/cli/report.ts（仅 P3 负臂临时改动后复原，⛔ 不留任何 diff）
- tasks/gap-ac1011-f1-usage-verb-pin-stale-after-domain-history-query-evidence.md
