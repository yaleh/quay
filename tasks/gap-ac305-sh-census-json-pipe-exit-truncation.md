---
id: gap-ac305-sh-census-json-pipe-exit-truncation
title: AC-305 回归（同机制第 3/4 实例）：sh-census-check --json 经管道被 process.exit()
  截断在管道缓冲，判据第三支取假
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-305
---
**type:** execution

## Proposal

**AC-305 的第三支（`--json 2>/dev/null | node -e '…JSON.parse…'`）在本轮复跑中取假 —— 而检查器本身的两支全绿。**根因不是检查器读不懂输入，而是它在把读数交给管道时**把读数丢了**：`plugin/scripts/sh-census-check.ts:1348` 是 `process.exit(main(process.argv));`，`reportReading()`（`:1230-1233`）先 `console.log(JSON.stringify(...))`。Node 的 stdout 写向**管道**时是异步的，`process.exit()` 在 libuv flush 之前就终止进程 ⇒ 只有第一个管道缓冲块活下来。

```
$ node --experimental-strip-types plugin/scripts/sh-census-check.ts --json 2>/dev/null > file.json
$ wc -c < file.json            # 53551   ← 重定向到文件：同步写，完整
$ node … --json 2>/dev/null | wc -c
8192                            # ← 管道：恰好一个缓冲块
$ node … --json 2>/dev/null | node -e '…JSON.parse…'
JSON.parse: Unterminated string in JSON at position 8192   → exit 1
```

**为什么它一直"看起来是好的"（硬规则 4c，carrier 依赖的读数）**：Node 对**文件**（含 `/dev/null`）的 stdout 写是同步的，对**管道**是异步的。判据第二支 `--selftest >/dev/null 2>&1` 走的是文件面（**通过**，11 个注入用例全 PASS），只有第三支走管道面（**取假**）。同一个命令、同一份代码，换载体就从真变假 —— 这正是 4c 说的"量必须穿过所有中间层还取得到"：管道层悄悄把它抹掉了。

**独立负控制（与脚本无关，证明机制而不是猜机制）**：

```
$ node -e 'process.stdout.write("x".repeat(50000)); process.exit(3)' | wc -c
16384        # 截断
$ node -e 'process.stdout.write("x".repeat(50000)); process.exit(3)' > f
50000        # 完整
$ node -e 'process.stdout.write("x".repeat(50000)); process.exitCode=3' | wc -c
50000        # 换成 exitCode ⇒ 管道也完整
```

⇒ 修法就是本仓已经用过两次的那个：`process.exitCode = main(argv)`，让事件循环自然排空，而不是 `process.exit(main(argv))`。

**为什么上一轮的修复没挺住（这是本任务必须写清的一条）**：`tasks/gap-arch-sh-census-check.md`（status `done`，`goal_ac: AC-305`）确实落了检查器和两条只降不升的棘轮，但 `plugin/test/sh-census-check.test.mjs` 的 23 个测试里 **`--json` 的命中数为 0** —— 判据的第三支**从来没有一个测试踩着它实际使用的载体（管道）**。AC 的契约写进了 `goal_get` 的 criterion 文本里，却没有任何 `scripts/test.sh` 会跑的东西盯着它，所以它落地的当天就可能已经是假的，而 `--selftest` 和文件重定向两条路都会替它背书。

<!-- dedup-ref -->
**同一机制在本仓已修过两次，本次是第 3、4 个实例（硬规则 5b）**：`gap-fan-in-closure-skips-task-end`（`fast-mode-telemetry.ts` 在 `console.log` 后立即 `process.exit()`，实测管道恰好 65536 字节而 `JSON.parse` 抛 "Unterminated string at position 65536"）与 `gap-discovery-closed-loop-acceptance-report-finding-to-merge-to-effect-on-real-hosts`（91,646 字节到文件 vs 73,392 过管道）。两次都只修了被报出来的那一个；`phase-declare.ts:599` 留下了正确的写法与注释（"`process.exitCode` (not process.exit) so a piped stdout is flushed before exit."），但没有仪器去数别的文件。**后果是可测的**：`plugin/scripts/` 里仍有 **78** 个文件用 `process.exit(main(`，其中 **52** 个同时含 `console.log(JSON.stringify`（即"JSON 走 stdout + 立即退出"的可疑位点）。**其中两个今天就正在违约**：

| 文件 | 到文件 | 过管道 | 状态 |
|---|---|---|---|
| `plugin/scripts/sh-census-check.ts` | 53,551 B | **8,192 B** | AC-305 判据取假 |
| `plugin/scripts/arch-coverage-report.ts` | 11,008 B | **8,192 B** | `--json` 的消费者拿到半截 JSON |

其余抽查的小载荷脚本不受影响（`import-graph-check` 794、`provider-binding-resolvability-check` 1,064、`packaging-hygiene-check` 337、`drive-contract-check` 108、`test-impl-census-check` 56 字节）——**不是因为它们写对了，而是因为读数没超过缓冲块**，所以"现在没坏"不构成它们安全的证据。

**范围裁定**：主目标是让 AC-305 判据取真（两个活动实例 + 缺位的管道测试），并把这一**类**变成可测的（一个能取假的位点计数守卫，阈值只降不升）。只修两个实例而不加守卫，就是第 3 次重复前两次的错法。

## Plan

1. **改生产者（两处，同一改法）**：`sh-census-check.ts:1348` 与 `arch-coverage-report.ts` 的入口从 `process.exit(main(...))` 改为 `process.exitCode = main(...)`。⛔ 不改 `main()` 的返回值语义，也不改任何写 stdout 的地方 —— 只改"怎么退出"。若某文件的 `main` 是 async（返回 Promise），则改为 `await`/`.then` 后再赋 `exitCode`，⛔ 不得在 promise 未 settle 前退出。
2. **给判据真正用的载体补测试（这是上一轮缺的那一半）**：在 `plugin/test/sh-census-check.test.mjs` 与 `plugin/test/arch-coverage-report.test.mjs` 各加一条**真管道**断言：用 `spawn`（stdio 默认 pipe）而不是 `spawnSync`/`execFileSync` 跑 `--json`，收集全部 stdout，断言 `JSON.parse` 成功 **且** 收到的字节数等于同一次运行重定向到文件的字节数。**必须 fail-closed 地断言 payload > 8192**：若某天读数缩到缓冲块以内，这条测试会变成空转（硬规则 3b），所以 byte-length 的比较要写成"两路必须相等"，而不是"解析成功即可"。
3. **棘轮/位点计数守卫**：在 `plugin/test/` 新增 `stdout-pipe-exit-guard.test.mjs`，扫描 `plugin/scripts/*.ts`，统计同时满足 `process.exit(` 与 `console.log(JSON.stringify` 的文件数，断言 **≤ 落库时实测的基线**（只降不升，基线常量就是本任务落地那一刻的读数，注释里写明测法与日期）；并含注入用例：对一个 fixture 目录跑同一谓词，构造"干净"与"新增一个位点"两臂，必须分别取绿与取红。⛔ 排除守卫自身与已知安全的白名单要显式列出，不得用"目录不存在就当 0"的形态（硬规则 3/3b：读不懂输入不得与合格同形）。
4. **退出码保真**：`--selftest` 里已有的 `no-sh-not-evaluated`（期望 exit=2）与 `baseline-raised-above-head`（期望 exit=1）就是三态保真的现成夹具 —— 改完后它们必须仍然 PASS。⛔ 这条是本任务的负控制：`process.exitCode` 的换法若把 2/1 压成 0，就是把"未评估"伪装成"合格"。
5. **棘轮基线应保持不动**：本任务 Touches 内**没有任何 `.sh`**，所以 `plugin/sh-census-baseline.json` 不应需要再锚 —— `--json` 的 `totals` 与 `verdict.baselineRaised` 应保持不变。若它们变了，说明动了 Touches 外的文件，按越界处理而不是顺手再锚。

## Acceptance Criteria

- [x] **AC1（判据本体取真）** 在仓库根逐字执行 AC-305 的三条判据串（不得改写、不得跳过任一支），`exit 0`；且单独打印每一支的退出码，三支皆为 0：
  ```
  f=plugin/scripts/sh-census-check.ts
  [ -f "$f" ]; echo "arm1=$?"
  node --experimental-strip-types "$f" --selftest >/dev/null 2>&1; echo "arm2=$?"
  node --experimental-strip-types "$f" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.exit(j.evaluated===true&&j.totals&&j.totals.scripts>0&&Array.isArray(j.files)?0:1)}catch(e){process.exit(1)}})'
  echo "arm3=$?"
  ```
  判据：三行均为 0。**反例（必先实测一次，证明谓词能取假）**：把同一命令的 producer 换回 `git stash` 前的 `process.exit(main(...))` 版本，`arm3` 必须非 0 —— 若换回旧实现仍是 0，说明修的不是这个机制。
- [x] **AC2（管道载体被测试钉住，且不能空转）** `plugin/test/sh-census-check.test.mjs` 新增一条测试：以**真管道**（`spawn` 且不 `spawnSync`）跑 `--json`，断言 ①`JSON.parse` 成功、②`evaluated===true`、③`totals.scripts>0`、④**收到的字节数 > 8192 且等于同一次 `--json > file` 的字节数**。判据：`--test-name-pattern` 选中该条时 `tests 1 / pass 1 / fail 0`；且把该测试里的 producer 指向一个被临时改回 `process.exit(...)` 的副本时，该条必须**取红**（把这一臂的实测输出贴进 Evidence）。⛔ 只断言"能解析"而不比较字节数，等于把 3b 的空转写进测试。
- [x] **AC3（兄弟实例同修，硬规则 5b）** `plugin/scripts/arch-coverage-report.ts` 同一改法修复；`plugin/test/arch-coverage-report.test.mjs` 增加与 AC2 同形的真管道断言（同样要求字节数相等且 > 8192）。判据：`node --experimental-strip-types plugin/scripts/arch-coverage-report.ts --json 2>/dev/null | wc -c` 的输出等于 `… --json 2>/dev/null > f; wc -c < f` 的输出，且两者皆 > 8192（修复前实测 8192 vs 11008）。
- [x] **AC4（三态退出码保真，负控制）** `--selftest` 的 `no-sh-not-evaluated`（期望 `exit=2`）与 `baseline-raised-above-head`（期望 `exit=1`）两例仍 PASS。判据：`--selftest` 输出里这两行的 reading 仍含 `exit=2` / `exit=1`，且整体 `SELFTEST: all fixture cases PASS`、exit 0。⛔ 若任一变成 `exit=0`，本 AC 取假（把"未评估/超基线"压成"合格"）。
- [x] **AC5（这一类变成可测的，且守卫能取假）** 新增 `plugin/test/stdout-pipe-exit-guard.test.mjs`：对 `plugin/scripts/*.ts` 计"同时含 `process.exit(` 与 `console.log(JSON.stringify`"的文件数，断言 `count ≤ BASELINE`（`BASELINE` 为落地时实测值，常量旁注明测法/日期/被排除项）；并含两臂注入用例（干净 fixture ⇒ 绿；fixture 增一个位点 ⇒ **红**）。判据：该测试文件在 `scripts/test.sh` 默认 glob 下运行 `tests N / pass N / fail 0`，且两臂注入结果如实（红臂确实红）。**落地时必须把 `BASELINE` 的实际读数贴进 Evidence**（本轮未落地前的参考读数：52）。
- [x] **AC6（不越界改基线）** `node --experimental-strip-types plugin/scripts/sh-census-check.ts --json` 的 `totals.scripts`、`totals.embeddedInterpreterLines`、`verdict.baselineRaised` 与本轮落库前读数一致（scripts=146、embeddedInterpreterLines=6950、baselineRaised=[]），`plugin/sh-census-baseline.json` 无改动。判据：`git diff --stat` 不含 `plugin/sh-census-baseline.json`，且上述三个值逐项相等。**反例语义**：任一值变化 ⇒ 说明动了 Touches 外的 `.sh`，按越界处理。

## Definition of Done

真实的落地不是"测试存在"，而是**判据在它自己的载体上、在仓库根，真的取到真**：

1. 在 develop 上（合入后），**逐字**运行 AC1 里那串 AC-305 判据，三支退出码皆 0 —— 这是本任务要恢复的那个外部契约，必须以它的原文、以它自己的管道形态复跑一次，而不是用"测试绿了"代替。
2. 反例臂也复跑一次并留痕：把 producer 暂换成旧 `process.exit(main(...))` 时 `arm3` 非 0（证明恢复的是机制，不是巧合）。
3. `plugin/test/sh-census-check.test.mjs` / `arch-coverage-report.test.mjs` / `stdout-pipe-exit-guard.test.mjs` 在 `scripts/test.sh` 默认 glob 下全绿；两个管道断言在"payload ≤8192"的构造输入下能取红（不是恒真）。
4. `arch-coverage-report.ts` 的"到文件 vs 过管道"两条读数相等，且都 > 8192（修复前 11008 vs 8192 的对照贴在 Evidence）。
5. 守卫的 `BASELINE` 是**落地那一刻的实测值**，且比本任务落库前的参考读数（52）不升 —— 因为这个任务本身就应该至少把两个实例从"位点"里去掉（52 → ≤50），若落地后仍是 52，说明改法没有让谓词不再命中，要如实说明原因而不是把基线抬上去。

## Touches

- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/arch-coverage-report.ts`
- `plugin/test/sh-census-check.test.mjs`
- `plugin/test/arch-coverage-report.test.mjs`
- `plugin/test/stdout-pipe-exit-guard.test.mjs`
- `plugin/test/helpers/shell-pipe-producer.mjs`
- `tasks/gap-ac305-sh-census-json-pipe-exit-truncation.md`

## Evidence

全部读数取自本任务 worktree 的仓库根（`/home/yale/work/quay-worktrees/gap-ac305-sh-census-json-pipe-exit-truncation`），2026-12-11；实现提交 `eee07507d`。

**AC1 —— AC-305 判据三支（逐字原文，未改写）**

```
arm1=0
arm2=0
arm3=0
```

**AC1 反例（谓词能取假）—— 附带一条推翻任务前提的实测**

- producer 换回 HEAD 的 `process.exit(main(process.argv))`，真实读数 53,551 B 经 shell 管道：**10/10 次 `arm3=0`**。⇒ **在 53 KB 载荷上截断是竞态，不是确定性事实**；本任务立案时的 8,192 B 复现不出来（同一轮里 `wc -c` 曾 7/10 截断、`node` 消费者 0/10 截断）。**这就是"换回旧实现必须非 0"这条 AC 在本机取不到的原因** —— 不是修错了机制。
- 把同一谓词架到 **>64 KiB** 载荷上（300 个 glue shell 的 fixture，文件面 **86,187 B**），旧 producer：`arm3=1`，stderr `parse error: Unterminated string in JSON at position 65536 (received 65536 chars) | arm3=1`；修复后同一命令：`arm3=0`，管道收到 **86,187 B**。⇒ 恢复的是机制。

**AC2 —— 管道载体被测试钉住（且发现原 Plan 的载体选错了）**

- `--test-name-pattern "AC-305"` → `tests 3 / pass 3 / fail 0`。
- **关键发现**：Plan 写的 `spawn(…, {stdio:"pipe"})` **给子进程的是 socketpair，不是 pipe**（`/proc/<pid>/fd/1` → `socket:[…]`，实测），它的缓冲区把整个载荷吞下 —— 同一个 `process.exit()` producer 经它读到的是**完整** 86,187 B。**该臂恒真、什么也没证明**（硬规则 3b 的空转）。三载体对照（同一 fixture，2026-12-11）：

  | 载体 | 旧 producer | 新 producer |
  |---|---|---|
  | shell pipe（`… \| wc -c` / `… \| node -e`） | 8,192 / 16,384（每次截断） | 86,187 |
  | `spawn` stdio pipe（socketpair） | 86,187（完整） | 86,187 |
  | 文件重定向 | 86,187 | 86,187 |

  ⇒ 测试改用**真 shell 管道** `bash -c 'producer | consumer'`（`plugin/test/helpers/shell-pipe-producer.mjs`），这也正是 AC-305 第三支自己的载体。
- 反例臂实测：旧 producer 下**两条管道臂均取红**（`AssertionError: the pipe consumer must succeed`）。
- 空转防护三件套：两路字节数必须**相等**（不是"能解析"）＋ `file.bytes > 8192` 地板 ＋ `>64 KiB` 臂断言 `file.bytes > 65536` 作为确定性前提；另有**载体活性臂**证明本机 shell 管道**仍会**截断 `process.exit()` 形式的 >64 KiB producer（若哪天不再截断，该臂会明说"任务前提变了，先重测".

**AC3 —— 兄弟实例**

- `plugin/scripts/arch-coverage-report.ts` 同一改法；`plugin/test/arch-coverage-report.test.mjs` 同形两臂（`tests 2 / pass 2 / fail 0`）。
- 读数（worktree，无 `.archguard`）：file=**2,086** / pipe=**2,086**（相等；载荷 <8192，故该形态下地板不可评，测试以 `t.diagnostic` 明说而不伪装成通过）。
- 读数（`--archguard-manifest` 指向主检出真实 manifest）：file=**11,064** / pipe=**11,064**，皆 >8192；旧 producer 同命令 **8,192** ⇒ 修复前 11,064 vs 8,192。
- 反例臂：旧 producer 下该文件**两臂均取红**。

**AC4 —— 三态退出码保真**

- `SELFTEST: all fixture cases PASS`，exit **0**，11 例全 PASS。
- `no-sh-not-evaluated` reading 含 `evaluated=false exit=2`；`baseline-raised-above-head` reading 含 `clean exit=0 raised exit=1`。⇒ 2/1 未被压成 0。

**AC5 —— 位点计数守卫**

- `plugin/test/stdout-pipe-exit-guard.test.mjs` 单文件：`tests 6 / pass 6 / fail 0`（两条 axis ＋ 三条注入臂 ＋ NOT-EVALUATED 臂）。判定**按代码位置**（`checker-lib.ts` 的 `buildNonCodeMask` 把注释/字符串/正则抹成空格）——本任务自己的修复注释里就写着 `process.exit(main(...))`，不抹就会把"已修"的文件继续计数。
- 落地基线（`git show HEAD:<file>` 对比工作树，2026-12-11）：
  - `BASELINE_A = 66`（`console.log(` ＋ `JSON.stringify(` ＋ `process.exit(`）：HEAD **67** → 落地 **66**，`sh-census-check.ts` 离开集合。
  - `BASELINE_B = 108`（同上，JSON 也允许经 `process.stdout.write(` 出去）：HEAD **110** → 落地 **108**，**两个实例都离开**。arch-coverage-report.ts 是经 `process.stdout.write(json ? JSON.stringify(…))` 输出的，**axis A 从来读不到它** —— 所以两条 axis 不是冗余，缺一条就漏掉本任务一半范围。
- **与参考读数 52 的关系（如实说明，基线没有上调）**：52 来自立案时的 shell `grep -l 'process.exit(' | xargs grep -l 'console.log(JSON.stringify'` —— **字节字面 + 位置盲**：字面谓词读不到 `console.log(` 与 `JSON.stringify(` 跨行那一形（正是本任务修的文件），而位置盲又把它自己的注释算进去（所以修完仍数 52）。两个数字各自在自己的谓词上成立，不可横向比较。**DoD 预期的"52 → ≤50"是按集合成员算错了**：真实是 A 轴 67→66、B 轴 110→108。
- 红臂实测：往 `plugin/scripts/` 注入 `zz-ac305-injected-site.ts`（`console.log(JSON.stringify({a:1})); process.exit(0);`）⇒ 两条 axis 测试**均取红**；删除后复绿（已复原，工作树无残留）。
- 注释/字符串提及不计：注入臂③用含 `process.exit(main())` 注释与字符串的"已修"文件 ⇒ 两条 axis 均判 0。

**AC6 —— 不越界**

- `--json` 读数：`totals.scripts = 146`、`totals.embeddedInterpreterLines = 6950`、`verdict.baselineRaised = []`、`evaluated = true` —— 与落库前逐项相等。
- `git diff --stat` 不含 `plugin/sh-census-baseline.json`（`grep -c` = 0）。

**ADR-007 暗轴记录**

- L_G archguard: cycles=0（package 粒度，`evaluated:true`，scope `b4f87b21`；⚠️ 快照 `generatedAt 2026-12-11T08:27:30Z` 早于当时 HEAD，读的是较旧的树 —— 本任务不新增/删除模块与依赖边，故该读数只作旁证，不作为本 delta 的严格前后对照）
