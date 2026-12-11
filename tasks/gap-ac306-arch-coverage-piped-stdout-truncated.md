---
id: gap-ac306-arch-coverage-piped-stdout-truncated
title: AC-306 回归（同机制第 4 实例）：arch-coverage-report --json 经管道被 process.exit() 截断在
  8192 B，判据第三支取假
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-306
---
**type:** execution

## Proposal

**AC-306 的第三支判据（`--json 2>/dev/null | node -e '…JSON.parse…'`）在本轮复跑中取假 —— 而仪器本身、`--selftest`、文件重定向三条全绿。**根因是本仓已修过三次的那个机制，只是这台生产者的载荷刚好处在管道缓冲块边界：`plugin/scripts/arch-coverage-report.ts:1240` 先 `process.stdout.write(JSON.stringify(report, null, 2) + "\n")`，`:1255` 随即 `process.exit(main())`。Node 的 stdout 写向**管道**时是异步的，`process.exit()` 在 libuv 排空之前终止进程 ⇒ 读数在第一个管道缓冲块处被截断。

本轮实测（2026-12-11，仓库根 `/data/home/yale/work/quay`，tree `4dc2abc`，即当前 HEAD 的树）：

```
$ node --experimental-strip-types plugin/scripts/arch-coverage-report.ts --json 2>/dev/null > f
$ wc -c < f
11008      # 重定向到文件：同步写，完整
$ node --experimental-strip-types plugin/scripts/arch-coverage-report.ts --json 2>/dev/null | wc -c
8192       # 管道：5 次里 4 次恰好一个缓冲块（第 5 次 11008 ⇒ 竞态而非确定性）
$ node --experimental-strip-types plugin/scripts/arch-coverage-report.ts --json 2>/dev/null | node -e '…JSON.parse…'
parse-err=Expected double-quoted property name in JSON at position 8188 (line 316 column 2)  → exit 1
```

同一份代码、同一份读数，**换载体就从真变假**（硬规则 4c：量必须穿过所有中间层还取得到）。gate 台账两行正好落在竞态两侧：`11:14:24 verdict=pass`、`11:37:45 verdict=fail CAUSE=not-evaluated-on-real-tree`，`evaluationRoot` 相同、tree 相同。

**为什么上一轮的修复没挺住**：`tasks/gap-arch-coverage-self-report.md`（status `done`，`goal_ac: AC-306`）确实把仪器落了地，但它的 AC2/AC6 与 Notes 全部把读数**重定向到文件**（`> .quay/arch-coverage-report.latest.json`），而 `plugin/test/arch-coverage-report.test.mjs` 的 20 条测试走 `spawnSync` 小载荷，**没有任何一条踩着判据实际使用的管道载体**（现场复核：该测试文件连跑 3 次全绿）。文件面同步写 ⇒ 全绿；管道面异步写 ⇒ 4/5 截断。判据因此成了一枚硬币，且任务 done 之后没有任何测试会看见它翻面。

<!-- dedup-ref -->
**与在飞任务的关系（分开立案，不重复）**：`tasks/gap-ac305-sh-census-json-pipe-exit-truncation.md`（status `ready`，`goal_ac: AC-305`，worktree 已建 `41307a852`）的 Plan 第 1 步与 AC3 已经覆盖 `arch-coverage-report.ts` 的同一处改法。**分开立案的理由**：两个 AC 是不同的外部契约（AC-305 判 `sh-census-check`，AC-306 判 `arch-coverage-report`），而 `goal_ac` 是顶层标量、一个任务只能认领一个 AC —— 并案会让 AC-306 的 driver 看不到认领者而每轮重立案。调度器按 Touches 串行，两任务不会并发改同一文件；若 AC-305 任务已把该行改掉，本任务退化为「按 AC-306 原文复跑 + 补齐真管道断言 + 留证」。

**范围**：只改「怎么退出」并补上判据真正踩的那条载体。⛔ 不改 `main()` 的返回值语义、不改任何写 stdout 的地方、⛔ 不新建 `plugin/test/stdout-pipe-exit-guard.test.mjs`（那是 AC-305 任务自己的交付物，新建会 add/add 冲突并重复一份基线）。

## Plan

1. **改退出方式（一处）**：`plugin/scripts/arch-coverage-report.ts:1255` 的 `process.exit(main());` → `process.exitCode = main();`，与 `phase-declare.ts:599` / `ac56-recommended-deordered-check.ts:186` 同一写法。`main()` 当前是同步函数，不需要 await；⛔ 不把返回值语义改成 Promise。
2. **给判据真正用的载体补测试**：`plugin/test/arch-coverage-report.test.mjs` 增一条**真管道**断言（`spawn` 且 stdio 走 pipe，不是 `spawnSync`）：跑 `--json` 收集全部 stdout，断言 ①`JSON.parse` 成功 ②`evaluated===true` ③**收到字节数 > 8192 且等于同一次 `--json > file` 的字节数**。⛔ 只断言「能解析」等于把 3b 的空转写进测试：读数某天缩到缓冲块以内时解析照样通过，截断不可见。
3. **三态退出码保真（负控制）**：`--selftest` 里的 `bad-json-manifest-is-not-evaluated-with-exit-2` 与 `non-git-directory-is-not-evaluated-with-exit-2` 两例必须仍 PASS。改法若把 2 压成 0，就是把「未评估」伪装成「合格」（硬规则 3b）。
4. **判据原文复跑**：AC-306 的 criterion 逐字执行 5 次，五次全 exit 0（同一命令修复前 4/5 取假）。
5. **机制负控制（与脚本无关的合成生产者）**：`node -e 'process.stdout.write("x".repeat(50000)); process.exit(3)' | wc -c` 截断在 16384，同一命令换成 `process.exitCode=3` 应为 50000 —— 证明修的是机制，不是巧合。

## Acceptance Criteria

- [x] **AC1（判据本体取真，逐字原文）** 在仓库根（本任务 worktree 即可，worktree 内无 `.archguard/` 时 ts 行走 `NOT-EVALUATED`/`manifest-missing`，仍然满足判据词表）**逐字**执行 AC-306 的 criterion 文本，连跑 5 次，5 次皆 `exit 0`。判据：循环输出五行 `0`。⛔ 不得改写判据、不得把管道换成文件重定向（换载体就是换问题，硬规则 4c）。
- [x] **AC2（字节数相等，且反例能取假）** `node --experimental-strip-types plugin/scripts/arch-coverage-report.ts --json 2>/dev/null > f; wc -c < f` 与 `… --json 2>/dev/null | wc -c` **相等且都 > 8192**，连跑 5 次全相等；修复前对照 `11008 vs 8192` 贴进 Evidence。**反例臂**：把 `:1255` 临时改回 `process.exit(main());`，同一比较必须至少一次不相等；若 5 次全相等，说明该臂在本机空转，如实写进 Evidence 并改用 >64 KiB 合成载荷臂（`node -e 'process.stdout.write("x".repeat(50000))'` 一系）。
- [x] **AC3（载体被测试钉住，且不能空转）** `plugin/test/arch-coverage-report.test.mjs` 新增的真管道测试在 `scripts/test.sh` 默认 glob 下运行 `tests N / pass N / fail 0`；该条断言 `JSON.parse` 成功 ∧ `evaluated===true` ∧ **管道字节数 == 文件字节数 ∧ > 8192**。判据：`--test-name-pattern` 选中该条时 `pass 1 / fail 0`；且把 producer 指向一个被临时改回 `process.exit(...)` 的副本时该条**取红**，两臂输出贴进 Evidence。
- [x] **AC4（三态退出码保真，负控制）** `--selftest` 输出里 `bad-json-manifest-is-not-evaluated-with-exit-2` 与 `non-git-directory-is-not-evaluated-with-exit-2` 两行仍在且 PASS，整体 `SELFTEST: all fixture cases PASS` 且 exit 0。⛔ 任一变成 `exit=0` 本 AC 取假。
- [x] **AC5（不越界）** `git status --porcelain` 与 `git diff --stat` 里不出现 `plugin/test/stdout-pipe-exit-guard.test.mjs`（归 `gap-ac305-sh-census-json-pipe-exit-truncation` 交付；若其已合入则允许存在、本任务不得改动），且不改 `plugin/sh-census-baseline.json`、不改 `packages/**`。判据：两条命令输出逐项为空/不含。

## Definition of Done

真实落地不是「测试存在」，而是**判据在它自己的载体上、在仓库根真的取到真，且这一支不再靠竞态**：

1. 合入后在仓库根逐字复跑 AC-306 的 criterion，连跑 5 次全 exit 0（修复前同一命令 4/5 取假）—— 这是要恢复的那个外部契约，以它的原文、以它自己的管道形态复跑，而不是用「测试绿了」代替。
2. `--json` 的「到文件 vs 过管道」字节数相等且都 > 8192，5 次对照全等；旧写法（`process.exit(main())`）在同一对照下至少一次不相等。两组读数都贴进 Evidence。
3. 新增的真管道测试在 `scripts/test.sh` 默认 glob 下全绿，且在「producer 换回旧写法」的构造下取红（不是恒真）。
4. `--selftest` 的三态（0/1/2）保真：未评估仍是 exit 2，不是 exit 0。
5. Evidence 里写明三件事：修复前 `pipe=8192 / file=11008`（4/5 截断）的实测；台账 `11:14 pass / 11:37 fail` 的竞态两侧；上一轮 `gap-arch-coverage-self-report` 只在文件面验证、没有任何测试踩管道的缺口。

## Evidence

**实现说明（降级路径）**：生产者侧的修复在 dispatch 时**已随 AC-305 落在 develop 上**（commit `eee07507d`，5b sweep 同修 `sh-census-check.ts` 与 `arch-coverage-report.ts`，入口为 `process.exitCode = main()`）。因此按本任务 Proposal 的降级条款，Plan 第 1 步是 **no-op**，本任务的实际交付是 Plan 第 2 步缺的那一半：真管道断言补上判据自己的 `evaluated===true` 分支。`plugin/scripts/arch-coverage-report.ts` 本任务未改动（`git diff` 为空）。

### AC1 — criterion 逐字复跑

criterion 从 `goals/AC-306-*.md` 的 `criterion:` 块逐字提取（awk 去缩进，见 `/tmp/ac306-criterion.sh`），在 task worktree 根执行：

```
run1 exit=0  run2 exit=0  run3 exit=0  run4 exit=0  run5 exit=0
```

merge develop 之后再跑一次：5/5 exit 0。**修复前对照**（主检出仍为 `process.exit(main())`）：

```
run1 exit=0  run2 exit=0  run3 exit=0  run4 exit=1  run5 exit=0      # 4/5 绿，run4 取假
```

### AC2 — 「到文件 vs 过管道」字节数

修复后（本 worktree；`.archguard/` 是生成物且 gitignored，fresh worktree 里不存在 ⇒ 为这一条逐字读数把主检出的 `.archguard/query/manifest.json` 复制进 worktree，gitignored，不进 diff）：

```
run1..run5  file=11122  pipe=11122  equal=yes      # 5/5 相等且 > 8192
```

修复前（主检出，旧写法）：

```
run1..run5  file=11008  pipe=8192   equal=NO       # 5/5 不相等
```

**反例臂**（把 worktree 的 `process.exitCode = main();` 临时改回 `process.exit(main());`，测完立即恢复；恢复后该文件 `git diff` 为空）：

```
真实 11 KB 载荷：两边不相等（如 file=11122 pipe=8192）
合成 >64 KiB 臂：node -e '…"x".repeat(50000)…process.exit(3)' | wc -c → 8192 (4/5) / 50000 (1/5)
                node -e '…"x".repeat(50000)…process.exitCode=3' | wc -c → 50000 (5/5)
```

（Plan 第 5 步预期截断在 16384；本机实测 8192 —— 块大小依宿主，重点是不等式本身，不是那个字面量。）

### AC3 — 载体被测试钉住，且不空转

新增/补齐的断言在 `plugin/test/arch-coverage-report.test.mjs` 的 real-pipe 臂：`parseOk ∧ evaluated===true ∧ pipe bytes == file bytes ∧ > 8192`。

```
node --test --test-name-pattern "byte-identical to the file run and parses" …  →  tests 1 / pass 1 / fail 0
```

**取红臂**（producer 临时改回 `process.exit(...)`）：real-pipe 臂 1/5 取红（11 KB 是竞态，如实记录）；>64 KiB 确定性臂 **5/5 取红** —— 这才是「不是恒真」的保证。

Scoped gate `scripts/test.sh --for-task gap-ac306-arch-coverage-piped-stdout-truncated --allow-thin`：

```
tests 22 / pass 22 / fail 0        (exit 0)
```

（其中包含本任务两条 AC-305/AC-306 管道臂。）

### AC4 — 三态退出码保真

```
$ … arch-coverage-report.ts --selftest ; echo exit=$?
SELFTEST PASS: bad-json-manifest-is-not-evaluated-with-exit-2 — evaluated=false exit=2 reason=manifest-unreadable
SELFTEST PASS: non-git-directory-is-not-evaluated-with-exit-2 — evaluated=false exit=2 reason=not-a-git-worktree
SELFTEST: all fixture cases PASS
exit=0
```

两例仍是 `exit=2`，没有把「未评估」压成 0。

### AC5 — 不越界

```
$ git status --porcelain
 M plugin/test/arch-coverage-report.test.mjs
$ git diff --stat
 plugin/test/arch-coverage-report.test.mjs | 13 +++++++++++++
```

不含 `plugin/test/stdout-pipe-exit-guard.test.mjs`（它已在 develop 上、本任务未改动），不含 `plugin/sh-census-baseline.json`，不含 `packages/**`。

### DoD 第 5 条要求的三件事

1. 修复前实测：`file=11008 / pipe=8192`，5/5 不相等（Proposal 记录的 4/5 截断在 criterion 上复现为 run4 exit=1）。
2. 台账竞态两侧（`.quay/gate-events.jsonl`，两条 `evaluationRoot=/data/home/yale/work/quay`）：`2026-12-11T11:14:24 verdict=pass` 与 `2026-12-11T11:37:45 verdict=fail`。
3. 上一轮缺口：`gap-arch-coverage-self-report` 的 AC2/AC6 与 Notes 只走文件重定向（`> .quay/arch-coverage-report.latest.json`），测试走 `spawnSync` 小载荷 —— 没有任何测试踩判据实际消费的 shell 管道，所以任务 done 之后该机制仍可翻面。本轮把该载体钉进默认 glob，并用 >64 KiB 确定性臂保证它取红。

### ADR-007 暗轴

该轴仍暗,理由:本任务只补一条测试断言（`evaluated===true`）并复跑既有退出方式修复，不新增依赖边、不改包结构，L_D/L_G 读数对本次变更不成立。

## Touches

- plugin/scripts/arch-coverage-report.ts
- plugin/test/arch-coverage-report.test.mjs
- tasks/gap-ac306-arch-coverage-piped-stdout-truncated.md

## Notes

- 现场读数与复现命令记录在 Proposal（5 次对照；`JSON.parse` 在 position 8188 失败）。
- 台账锚点：`.quay/gate-events.jsonl` 中 AC-306 的 `11:14:24 pass` 与 `11:37:45 fail`，两条 payload 的 `evaluationRoot` 皆为 `/data/home/yale/work/quay`。
- 同机制的已修实例（供执行者参考写法，不必重读）：`phase-declare.ts:599`（`process.exitCode` 注释即该结论）、`fast-mode-telemetry.ts`、`sh-census-check.ts`（由 AC-305 任务修）。
