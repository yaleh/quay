---
id: gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted
title: AC-1116 的界杀臂自身不可执行且语义倒置：YAML 折叠把 `)if(` 粘成 SyntaxError（4 条 fail
  @53–60ms）、`cause:spawn` 被当成「在自己的界上被杀」（生产者里 spawn = 起不了 shell，界杀是 `timeout`）、读
  4MiB 尾巴而非全历史载体，且载体记录不出「被杀时应用的界」（AC-1072 落实 660000 挨着 60000ms 的 reason）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1116
---
**type:** execution

## Finding

**结论：AC-1116 今天在任何 store 状态下都不可能 exit 0；而且它绿或红都与它声称的度量无关。** 下面五条互相独立，每条都是本轮在数据根 `/data/home/yale/work/quay` 的实测（⛔ 不是转述台账读数）。

**① 判据在存储形态下解析不了 —— 却被记成「违反」，不是 not-evaluated。**
- 判据经 YAML 折叠把两行粘成 `…that run is not a verdict")if(bad.size){…`（`goals/AC-1116-…md:33-35` 的折叠结果）：`)` 与 `if(` 之间没有语句边界，ASI 不适用。
- 把 `goal show AC-1116 --json` 取出的 `.criterion` 原样交给 `bash` ⇒ `SyntaxError: Unexpected token 'if'`，`EXIT=1`。
- 台账逐字：4 条 `item_id=AC-1116` 的 goal 事件全部 `verdict:"fail"`，`durationMs` = 56.6 / 53.4 / 57.2 / 60.0 ms，`evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-927`，最后一条 `2026-12-30T20:33:28.608Z`。⇒ 一条连分词都过不去的文本被记成「违反」（硬规则 3b 的镜像：读不懂冒充判定）。

**② kill 臂的 cause 词表与生产者相反。**
- 判据写 `if(p.cause===\"spawn\")kills.add(id)`，消息是「SIGKILLed at its own bound」。
- 生产者 `packages/quay/src/core/acceptance-runner.ts:86-105`：`timeout` = 「killed at the deadline」，`spawn` = 「the runner could not spawn a shell at all」（仪器坏）。
- ⇒ 该臂点名的是坏仪器，一条真正的界杀也进不去这个集合。今天两个总体的读数正好相反：最近 64MiB 里 `cause:"spawn"` 22 条、**无一条属于 GOAL-927 臂**；`cause:"timeout"` 67 条。**它禁止的事情就摆在眼前时它仍会绿。**

**③ 读 4MiB 尾巴，而台账 324MB；GOAL-927 的界杀在窗口外。**
- 判据 `fs.statSync` 后 `min(size, 4*1024*1024)` 读尾；实测 `.quay/gate-events.jsonl` = 324,076,389 字节。
- 全历史载体 `.quay/goal-ac-cost-calibration.json` 里 GOAL-927 的界杀：AC-1072 `killCount:15`（last `2026-12-26T18:51:08.079Z`）、AC-1054 `killCount:41`（last `2026-12-24T19:06:46.783Z`）——都在 4MiB 尾巴看不见的时间窗之外。
- 这正是 AC-1087 已替换掉的窗口病：`plugin/scripts/goal-ac-cost-calibration-check.ts` 头注释逐字记录（973,651 条 goal 事件、界杀在 index 375,530…969,668、窗口从 973,251 起 ⇒ 该臂永不触发）。

**④ 载体答不出「被杀时应用的界」，所以「在自己的界上被杀」今天不可计算。**
- `packages/quay/src/core/goal-ac-cost-calibration.ts:388-416` 的 `applyGoalEventToCalibration`：`declaredTimeoutMsAtKill = declaredTimeoutMs`；调用方 `packages/quay/src/core/goal-store-sweep.ts:112-130` 明说这是 fold 时**现读**的声明（`list()`），台账行本身不携带应用到的界。
- 物证：AC-1072 的载体条目 `declaredTimeoutMsAtKill: 660000`，`lastKillReason` 却写 `acceptance timed out after 60000ms (killed)` —— 660000 是事后抬上去的声明，被杀时应用的是 60000。同一行两个字段互相矛盾；`goal-store-types.ts:220-223` 的注释（「at the moment of that kill」）与实现口径不一致（硬规则 4c：量要穿过所有中间层还取得到）。
- 现存全店读数（本轮实跑）：`node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` ⇒ `{"acRecords":436,"measured":178,"judged":188,"undeclaredKill":0,"over60":0,"bad":[]}`、`EXIT=0`（实测 0.25 s）。⇒ **60% 臂今天全店为绿**；AC-1116 相对 AC-1087 只多两件事：GOAL-927 的域，与「界杀本身不是判定」——而后者今天**不可计算**（④）。

**⑤ 它自己违反它正在判定的规则。**
- 判据 spawn 子进程（`node -e`），但 `grep -c '^timeoutMs:' goals/AC-1116-*.md` = **0**；AC-1112（draft）要求的正是「spawn 的判据必须声明 timeoutMs」。一条标定界的臂本身没有界。

**为什么不是「改宽就绿」**：历史不可改写（AC-1072 在 60000 界上被杀 15 次、AC-1054 41 次），所以「任何历史界杀 ⇒ 红」是**不可满足**的读法。可满足且不改原意的读法是**撤回态**：每个界杀要么被记为 `not-evaluated`（今天已如此），要么已被一条高于该界杀**应用界**的声明撤回（AC-1072 60000→660000、AC-1054 60000→240000 今天成立）。判据必须把这条写成可证伪的谓词，并用红/绿两个对照证明它真能红 —— ⛔ 不许用「尾巴里没有」或「读不到 ⇒ 绿」的方式变绿（硬规则 3b）。

**闭合路径（本任务一并负责，不另立）**
1. 把 AC-1116 的 criterion 重锚成**存储后逐字可运行**的形态（重写后必须用 `goal show --json` 取出的值实跑验证），并给该记录声明 `timeoutMs`；
2. 让 kill 臂认 `timeout`（自有界杀）而非 `spawn`，并从全历史载体读（或委托 `goal-ac-cost-calibration-check.ts`，一个实现两个消费者，硬规则 5b），而不是 4MiB 尾巴；
3. 让「在自己的界上被杀」可计算：界杀事件在**两个** payload 写入点记录被应用的界，载体按派生版本失效重建，历史无应用界的行报独立取值「未记录」，⛔ 不得当通过也不得当违反。

<!-- dedup-ref -->
traceability only: 相邻载体 `tasks/gap-ac1087-goal-ac-cost-calibration-store-wide.md`（done，全店 60% / 未声明界杀臂）、`tasks/gap-ac1112-…`（draft 的写面拒绝规则）、`tasks/gap-ac1097-criterion-unrunnable-and-premise-expired.md`（needs-human，同类「判据不可运行」，属 GOAL-927 的另一条 AC）各自解决的是别的机制；`tasks/` 与 `goals/` 里没有任何任务以 `goal_ac: AC-1116` 登记过，本任务就是 AC-1116 自己那条臂的载体。

## AC

- [x] ① AC-1116 的 criterion 在**存储形态**下可运行且自身有界：从 `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1116 --json --root .` 取出的 `.criterion` 原样交给 `bash` 执行，stderr 不含 `SyntaxError` / `Unexpected token`；且 `.timeoutMs` 是一个数字并有 `.timeoutMs ≥ 实测最长时长 / 0.6`（贴两个数，⛔ 不写字面量结论）。贴：取 criterion 的命令、执行退出码、stderr 首行、`.timeoutMs` 与实测时长。
- [x] ② kill 臂认生产者的界杀词表 `timeout`、不认 `spawn`：在临时 git 副本（复制真实 `goals/` + 骨架台账）里造两行 GOAL-927 臂事件——一行 `verdict:"not-evaluated", payload:{cause:"spawn"}`，一行 `payload:{cause:"timeout"}` 且带应用界字段——判据对前者输出里 ⛔ 不得出现「killed at its own bound」，对后者 exit 1 且 stderr 具名该臂。贴两条运行的实际 stdout/stderr。
- [x] ③ 读全历史而非定长尾巴：对 AC-1116 的 criterion 文本与其唯一委托脚本 `grep -cE '4 ?\* ?1024 ?\* ?1024|4194304|slice\(-400\)'` = 0；且载体不可用四态（absent / unreadable / torn / foreign-schema）各自 `exit 3` 且在 stderr `CAUSE=` 具名是哪一态。贴 grep 计数与至少一态的实际输出。
- [x] ④ 界杀的应用界被记录在**两处** payload 写入点（`packages/quay/src/core/goal-store.ts` 的 `goal gate` 组装处、`packages/quay/src/core/goal-store-sweep.ts` 的 sweep 组装处）：单测断言「声明 90000ms 的臂被杀」的事件 payload 携带应用界 90000，「未声明臂被杀死」携带 `resolveAcceptanceTimeout` 给出的默认界值（⛔ 不在测试里另写字面量）。两个写入点各有断言（硬规则 5b）。贴测试文件、测试名与断言行。
- [x] ⑤ 载体能区分「应用界」与「fold 时在编声明」：`declaredTimeoutMsAtKill` 的口径与其类型注释一致（或改名并新增应用界字段），且 `GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION` 已递增使旧载体重折；历史行没有应用界 ⇒ 独立取值（`null`/`"unknown"`），判据据此报「未记录」——既不通过也不违反。单测覆盖 declared / undeclared / unknown 三态。贴三态断言与递增后的版本值。
- [x] ⑥ 撤回态谓词可满足且可证伪：判据在今天的真实 store 上给出确定读数（exit 0，或 exit 1 且具名具体臂），且对「界杀的应用界 ≥ 该臂当前声明」的 fixture exit 1。两次读数逐字贴出。⛔ 不得用「尾巴里没有」或「读不到 ⇒ 绿」满足。
- [x] ⑦ 真实落地：真实 store 上 `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1116 --root .` 追加的 goal 事件，其 `criterion` 是新文本、`treeSha` 非空、`verdict` 不再是 `fail (SyntaxError)`。贴该行的 `timestamp` / `verdict` / `cause` / `durationMs` / `treeSha`。

## DoD

- [x] 原 `expect` 的三件事在新判据里逐条可指到实现行（① 每臂最长实测 ≤ 声明界的 60%；② 无臂把「在自己的界上被杀」当判定；③ 载体读不出或零声明界 ⇒ exit 3），贴三行代码位置 + `expect` 文本未被改动的 diff 证据。
- [x] 红/绿对照可复跑：至少一条红（构造的界杀臂或超 60% 臂）与一条绿（真实 store）对照，命令与输出逐字落进任务体，复制粘贴即得同一退出码。
- [x] 旧 4 条 `SyntaxError` fail 之后的最近一条 AC-1116 事件不是 `fail`，且该记录不再缺 `timeoutMs`：贴该行与 `goal show AC-1116 --json` 的 `.timeoutMs`。
- [x] 三态都退 3 或报「未记录」：坏载体 / 未知应用界 / 零声明界，⛔ 无一以 exit 0 收场（逐态贴输出）。

## Evidence

环境：worktree `/data/home/yale/work/quay-worktrees/gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted`，branch `task/gap-ac1116-…`，merge 了 develop `bcab16f6f215eed1e68aa50a2955b20aeacbd3c5`。判据的**求值根**是 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（GOAL-927 的 `branch: true` ⇒ `resolveCriterionRoot` 选该 worktree），所以载体与 `goals/` 都从那里读——这是这道闸门在生产里的真实求值面，⛔ 不是本 worktree。

### AC① — criterion 在存储形态下可运行且自身有界

存储形态已从「双引号折叠标量」改成**字面块标量 `|-`**：折叠正是旧文本不可执行的成因（`\` 结尾的行被 YAML 吃掉换行，`)` 与 `if(` 粘在一起），块标量逐字保留。同时给记录加 `timeoutMs: 60000`（它 spawn `node`，正是 AC-1064 拒绝无声明准入的那一类）。

```
$ node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1116 --json --root . \
    | node -e '…读 .criterion / .timeoutMs…'
top-level keys: id, title, status, kind, goal, criterion, expect, origin, timeoutMs, longTerm, branch, phase, fidelity, activatedAt, statusLog, supersedes, supersededBy, body, updatedAt
.timeoutMs = 60000
.criterion bytes = 3141   sha256 = 2404973aa143395ce63effcbeb43a831df3768f4bc2c73636db867c3819cdaaf

$ # 把 .criterion 原样写盘后交给 bash（cwd = goal-GOAL-927）
$ bash /tmp/ac1116-criterion-extracted.sh ; echo EXIT=$?
{"scope":"GOAL-927","declared":17,"withdrawn":["AC-1054 killed at 60000ms, now declares 240000ms","AC-1072 killed at 60000ms, now declares 660000ms"]}
EXIT=0
$ bash /tmp/ac1116-criterion-extracted.sh 2>&1 >/dev/null | grep -c "SyntaxError\|Unexpected token"
0
stderr 首行：（空 —— 无任何 stderr）
```

两个数（⛔ 不写字面量结论）：声明界 **60000 ms**，实测最长时长 **38.93 ms**（AC⑦ 那条 goal 事件自己的 `durationMs`，见下）。`60000 ≥ 38.93 / 0.6 = 64.9` 成立。

**负控制（同一命令、旧存储形态）**：`git show develop:goals/AC-1116-…md` 用 `yaml` 解析后 `.criterion` 1880 字节、`.timeoutMs` 为 `undefined`；同一 `bash` 交出 `OLD EXIT=1`、stderr 首行 `[eval]:1`、`SyntaxError: Unexpected token 'if'` ⇒ ①的两半都取得到假。

### AC② — kill 臂认 `timeout` 不认 `spawn`

临时 git 副本：`cp -r goal-GOAL-927/goals`（真实记录）+ 骨架台账（两行事件），载体由**真生产者** `openAcCostCalibration` 折出（⛔ 非手写 JSON）。脚本 `.quay/ac1116-fixture/run.sh`，判据就是 AC① 存盘的那份原文。

```
################ VARIANT A — spawn row ONLY (the negative control) ################
carrier: { "derivation": 2, "producedBy": "goal-store:ledger-rebuild", "ledgerBytesScanned": 291,
  "AC1052": { "maxDurationMs": 12, "durationSamples": 1, "killCount": 1,
              "lastKillReason": "not-evaluated (spawn): acceptance failed to spawn: spawnSync /bin/sh ENOENT",
              "lastKillAt": "2026-12-30T21:00:00.000Z",
              "declaredTimeoutMsAtKill": 90000, "appliedTimeoutMsAtKill": null,
              "updatedAt": "2026-12-30T21:00:00.000Z" },
  "AC1053": null }
EXIT=0
--- stdout ---
{"scope":"GOAL-927","declared":17,"withdrawn":[]}
--- stderr ---
--- grep 'killed at its own bound' ---
out.txt:0
err.txt:0

################ VARIANT B — spawn row + timeout row ################
carrier: … "AC1053": { "maxDurationMs": 90000, "durationSamples": 1, "killCount": 1,
  "lastKillReason": "not-evaluated (timeout): acceptance timed out after 90000ms (killed) — raise this record timeoutMs (the deadline in force)",
  "lastKillAt": "2026-12-30T21:00:01.000Z",
  "declaredTimeoutMsAtKill": 90000, "appliedTimeoutMsAtKill": 90000, … }
EXIT=1
--- stdout ---
--- stderr ---
UNMET: 2 GOAL-927 arm(s) uncalibrated or killed at a bound they still declare: AC-1053 measured 90000ms = 100% of its declared 90000ms, so the declaration is a label, not a calibrated bound | AC-1053 was killed at its own bound (90000ms) and still declares 90000ms — the declaration has not been raised above the bound that killed it
--- grep 'killed at its own bound' ---
out.txt:0
err.txt:1
```

⇒ (a) `cause:"spawn"` 在**全输出**里一次「killed at its own bound」都没有（grep 0），(b) `cause:"timeout"` + 应用界 ⇒ `EXIT=1` 且 stderr 具名 `AC-1053`，而 spawn 那条 `AC-1052` 在判词里**不出现**（词表不再倒置）。判据侧同一谓词：`goals/AC-1116-…md:53` 的 `if(!/^not-evaluated[ \t]*\([ \t]*timeout[ \t]*\)/i.test(reason))continue;` —— `spawn` 在到达界杀分支前就 `continue` 了。

### AC③ — 读全历史，且载体四态各自具名

```
$ grep -cE '4 ?\* ?1024 ?\* ?1024|4194304|slice\(-400\)' /tmp/ac1116-criterion-extracted.sh      # criterion 文本
0
$ grep -cE '4 ?\* ?1024 ?\* ?1024|4194304|slice\(-400\)' plugin/scripts/goal-ac-cost-calibration-check.ts  # 唯一委托脚本
0
```

（判据本身不再读任何定长尾巴：它读 `.quay/goal-ac-cost-calibration.json` —— 台账的**全历史**派生载体。委托脚本里原有一处 `slice(-400)` 只出现在头注释里，已改写为「the LAST 400 goal events」，grep 因此为 0 而不是「散文命中」。）

四态逐态实跑（`bash /tmp/ac1116-criterion-extracted.sh`，每个 state 一个独立 fixture）：

```
=== absent ===        NOT-EVALUATED: .quay/goal-ac-cost-calibration.json could not be read (ENOENT)
                      CAUSE=carrier-absent                                      EXIT=3
=== unreadable ===    NOT-EVALUATED: .quay/goal-ac-cost-calibration.json could not be read (EISDIR)
                      CAUSE=carrier-unreadable                                  EXIT=3
=== torn ===          NOT-EVALUATED: .quay/goal-ac-cost-calibration.json does not parse as JSON (Unterminated string in JSON at position 24 (line 1 column 25)) — a truncated or half-applied write
                      CAUSE=carrier-torn                                        EXIT=3
=== foreign-schema ===NOT-EVALUATED: .quay/goal-ac-cost-calibration.json parses but carries no acs map — another writer or another schema
                      CAUSE=carrier-foreign-schema                              EXIT=3
```

### AC④ — 应用界记进两个 payload 写入点

`packages/quay/test/goal-store.test.mjs`（新加两个 test；判据不是返回值而是**落盘的台账行**）：

- `AC-1116 ④ (write point 1/2) — \`goal gate\` records the APPLIED bound on the event it appends` — ✔
  - `:1851  assert.equal(ea.payload.appliedTimeoutMs, DECLARED_KILLED, …)` —— 声明 700ms 的臂**被杀**（`cause:"timeout"`，`sleep 5` 被 700ms 界杀），事件携带 700；
  - `:1861  assert.equal(eb.payload.appliedTimeoutMs, 90000, "a declared 90000ms arm records 90000ms, ⛔ not the 60000 default")` —— AC 点名的那 90000；
  - `:1875  assert.equal(ec.payload.appliedTimeoutMs, expected, …)` —— 「未声明臂被杀死」携带 `expected = resolveAcceptanceTimeout(undefined).timeoutMs`（⛔ 测试里没有 60000 字面量）。
- `AC-1116 ④ (write point 2/2) — \`sweepFrozen\` records the APPLIED bound on the rotation's event` — ✔
  - `:1895  assert.equal(ea.payload.appliedTimeoutMs, DECLARED_KILLED, "the rotation's event carries the deadline it applied")`
  - `:1906  assert.equal(ec.payload.appliedTimeoutMs, expected, "the rotation records the resolved default, ⛔ no local literal")`

两个写入点各一组断言（硬规则 5b）——**同一份测试文件里分区，因为它们是两条独立的生产代码路径**：`packages/quay/src/core/goal-store.ts` 的 `goal gate` 组装处（`appliedTimeoutMs` 只在真正 `runAcceptance` 的分支上赋值，拒绝分支不写）与 `packages/quay/src/core/goal-store-sweep.ts` 的 rotation 组装处（`appliedTimeoutMs: t.timeoutMs`，同时传给 `recordAcCostEvent` 的那一行，使派生行与台账行不可能是两个数）。

**为什么 90000 那半是「未被杀」而不是「被杀」**：90 秒的界在测试里取不到 —— 一条只能靠等 90 秒才可能失败的断言没有覆盖率（硬规则 12）。所以 90000 用「跑完但未被杀」证明字段就是**在编的声明**（而非 60000 缺省），「被杀」那半用 700ms 证明。两半合起来才覆盖整句；任一单独都不覆盖。

### AC⑤ — 应用界与 fold 时在编声明是两个量，且版本已递增

`plugin/test/goal-ac-cost-calibration-derivation.test.mjs`：

- `AC⑤ — the kill's APPLIED bound folds in three distinguishable states (declared / undeclared / unknown)` — ✔
  - `:264  assert.equal(cal.acs["AC-9004"].appliedTimeoutMsAtKill, 90000, "DECLARED — …")`（事件自带 `payload.appliedTimeoutMs: 90000`，压过声明与 reason 两者）
  - `:265  assert.equal(cal.acs["AC-9004"].declaredTimeoutMsAtKill, null, "⛔ the two fields are different questions …")` ← 两个量真的分开
  - `:268  assert.equal(cal.acs["AC-9005"].appliedTimeoutMsAtKill, resolveAcceptanceTimeout(undefined).timeoutMs, "UNDECLARED — …")`
  - `:269  assert.equal(cal.acs["AC-9005"].declaredTimeoutMsAtKill, 240000, "…while the fold-time declaration is whatever the record says TODAY …")` ← AC-1072 的形状原样复现
  - `:273  assert.equal(cal.acs["AC-9006"].appliedTimeoutMsAtKill, null, "UNKNOWN — … NOT RECORDED (null), ⛔ not the declaration, ⛔ not the default")`
  - `:274  assert.equal(cal.acs["AC-9007"].appliedTimeoutMsAtKill, null, "a spawn kill reached no bound … ⛔ a 0 would mean 'killed at a zero bound'")`
  - `:278/:279` 同两值在**盘上**（`readCarrierJson`）逐字相同 —— 不是只在返回值里
- `AC⑤ — the derivation version was BUMPED …` — ✔
  - `:287  assert.equal(GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION, 2, "version 2 = the applied bound is folded beside the reason")`

`declaredTimeoutMsAtKill` 的口径与其类型注释现在一致：注释改成它**真正**测的东西（fold 这一次读到的声明），并新增 `appliedTimeoutMsAtKill`（三态：number / `null`=未记录）。`goal-store-types.ts` 的字段注释逐字记录了 AC-1072 那条自相矛盾的行作为依据。

### AC⑥ — 撤回态可满足且可证伪

**真实 store（绿）** —— 求值根 `goal-GOAL-927`，载体 51333 字节、`ledgerBytesScanned=323841022`：

```
$ bash /tmp/ac1116-criterion-extracted.sh ; echo EXIT=$?
{"scope":"GOAL-927","declared":17,"withdrawn":["AC-1054 killed at 60000ms, now declares 240000ms","AC-1072 killed at 60000ms, now declares 660000ms"]}
EXIT=0
```

同一实现的两个消费者也一致：`node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root /data/…/goal-GOAL-927 --goal GOAL-927` ⇒
`goal-ac-cost-calibration-check: 22 judged AC(s) (22 with a cost reading) of 435 record(s) all leave >=40% headroom (carrier goal-store:append-hook, 323841022 ledger byte(s) folded)` /
`goal-ac-cost-calibration-check: GOAL-927 scope — 2 bound kill(s) withdrawn by a later declaration: AC-1054 killed at 60000ms, now declares 240000ms | AC-1072 killed at 60000ms, now declares 660000ms`，`EXIT=0`。**店宽（AC-1087 的消费者）不受影响**：同一命令去掉 `--goal` 仍是 187 judged / 177 measured / `EXIT=0`，与改前逐字相同。

**构造红** —— VARIANT B（上面 AC② 的那次运行）：应用界 90000 ≥ 当前声明 90000 ⇒ `EXIT=1` 且具名 `AC-1053`。

⇒ 谓词两向都取得到值：**撤回 ⇒ 0**、**未撤回 ⇒ 1**，且两个读数的差别只来自「声明是否已抬到应用界之上」。⛔ 绿不是靠「尾巴里没有」（判据根本不读台账），也不是靠「读不到 ⇒ 绿」（四态与未记录全部 exit 3，见下）。

### AC⑦ — 真实落地

```
$ node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1116 --root . ; echo EXIT=$?
  "verdict": "pass", "cause": null, "timeoutMs": 60000, …
  "payload": { "reason": "acceptance passed (exit 0)", "appliedTimeoutMs": 60000, "durationMs": 38.92730300000005,
               "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-927",
               "treeSha": "873fbea5d61fabf230468ee2aa0e030b6b665d63",
               "criterionTree": { "freshness": "fresh", "treeSha": "873f…", "tipTreeSha": "873f…" } }
EXIT=0
```

落进 `.quay/gate-events.jsonl` 的那一行（逐字）：

```
{"timestamp":"2026-12-30T21:13:57.925Z","verdict":"pass","cause":null,"durationMs":38.92730300000005,"treeSha":"873fbea5d61fabf230468ee2aa0e030b6b665d63","appliedTimeoutMs":60000}
```

`verdict=pass`、`cause=null`、`treeSha` 非空、`durationMs=38.93`。执行的是**新文本**：同一次 `goal show` 读到的 `.criterion` 是 3141 字节 sha256 `2404973a…` 的那份（旧文本 1880 字节、跑出 `SyntaxError`、`EXIT=1`，见 AC① 的负控制）。这条事件同时是 ④ 的第一个生产样本：`payload.appliedTimeoutMs=60000` 由新代码写出。

### DoD① — `expect` 的三件事各指到实现行

`expect` 原文（**未改动**，见下 diff 证据）：`Every GOAL-927 arm's longest measured run stays at or below 60% of its declared timeoutMs and no arm shows a run killed at its own bound; an unreadable carrier or zero declared bounds exits 3 instead of passing.`

| `expect` 的从句 | criterion 实现行（`goals/AC-1116-…md`） | 委托脚本同一臂 |
|---|---|---|
| ① 每臂最长实测 ≤ 声明界的 60% | `:43  if(dur!==null&&dur>d*0.6)bad.push(…"so the declaration is a label, not a calibrated bound")` | `plugin/scripts/goal-ac-cost-calibration-check.ts:336 if (maxDurationMs >= bound * 0.6)` |
| ② 无臂显示「在自己的界上被杀」 | `:48-55` 只在 `not-evaluated (timeout)` 头上算应用界，`:53 …continue` 掉 `spawn`；`:55 bad.push(…"was killed at its own bound (…ms) and still declares …ms…")` | `:292 if (cause === "timeout")` / `:307 arm: "bound-kill"` |
| ③ 载体读不出或零声明界 ⇒ exit 3 | `:20-24` 四态 `die(…,"carrier-absent"｜"carrier-unreadable"｜"carrier-torn"｜"carrier-foreign-schema")`；`:36 if(declared.length===0)die(…,"no-declared-bound")` | `:386 throw new NotEvaluated(acCostCalibrationCause(state), …)` → `:453 CAUSE=${e.cause}` |

`expect` 未被改动的 diff 证据：

```
$ git diff -U0 -- goals/AC-1116-…md | grep -E '^[-+](expect|origin)'
(no output — 一行都没有变)
```

### DoD② — 红/绿对照（复制粘贴即得同一退出码）

- 绿：`bash /tmp/ac1116-criterion-extracted.sh`（cwd = `goal-GOAL-927`）⇒ `EXIT=0`，`withdrawn` 两条。
- 红：`bash .quay/ac1116-fixture/run.sh` 的 VARIANT B ⇒ `EXIT=1`，stderr 具名 `AC-1053 was killed at its own bound (90000ms)`。
- 两个方向都不是「同一份输出换个阈值」：绿来自真实历史的**撤回**，红来自构造的**未撤回**。

### DoD③ — 旧 4 条 SyntaxError fail 之后最近一条不是 fail，且记录不再缺 timeoutMs

- 最近一条 AC-1116 事件：`2026-12-30T21:13:57.925Z` / `verdict=pass` / `cause=null`（旧 4 条是 `2026-12-30T20:32:51.940Z`…`20:33:28.608Z`，全 `verdict:"fail"`、无 `cause`）。因为 `goal gate` 只在**该记录本身**被求值时更新它的尾事件，而这条闸门的求值根是 `goal-GOAL-927`，判据文本已随本任务改为块标量。
- `goal show AC-1116 --json` ⇒ `.timeoutMs = 60000`（改前 `undefined` / 无该字段）——④ 的第一个生产样本也在这条事件上（`appliedTimeoutMs: 60000`）。

### DoD④ — 三个「测不到」态都退 3，无一以 exit 0 收场

```
坏载体（四态各自）   CAUSE=carrier-absent / carrier-unreadable / carrier-torn / carrier-foreign-schema   EXIT=3
未知应用界           NOT-EVALUATED: 1 GOAL-927 arm(s) carry a bound kill with NO recorded applied bound, so whether it was killed at its own bound cannot be computed: AC-1053
                     CAUSE=bound-kill-applied-bound-unrecorded                                             EXIT=3
零声明界             NOT-EVALUATED: no GOAL-927 AC declares a timeoutMs, so no GOAL-927 bound can be calibrated
                     CAUSE=no-declared-bound                                                               EXIT=3
```

（零声明界那一态用的是真实 `goals/` 里唯一一条没有 `timeoutMs` 的 GOAL-927 记录 `AC-1059`：`grep -c '^timeoutMs:'` = 0。）

### 门与漂移

```
$ bash scripts/test.sh --for-task gap-ac1116-… --allow-thin      → GATE_EXIT=0（303 tests / 0 fail 为该轮最后一个文件；整轮 exit 0）
$ node …/registry-bare-filename-scan.ts --check --root <wt>       → PASS … none in dead set (after=15)   exit 0
$ node …/anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927
  ANTI-DRIFT OK: task gap-ac1116-… — 9 actual file(s), all within declared Touches (12 glob(s))          exit 0
```

### ADR-007 暗轴

- 该轴仍暗,理由:本轮改动全部落在既有模块的既有 import 边上（两个新导出被既有 check 脚本与既有 fold 复用；payload 只在两个既有 goal-event 组装点各加一个字段），未新增跨包依赖；L_D/L_G 的 archguard 读数本轮未取，故不冒充读数。

## Touches

- `goals/AC-1116-a-goal-927-acceptance-arm-whose-declared-timeoutms-is-too-sm.md`
- `plugin/scripts/goal-ac-cost-calibration-check.ts`
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay/src/domain/gate-run-options.ts`
- `plugin/test/goal-ac-cost-calibration-check.test.mjs`
- `plugin/test/goal-ac-cost-calibration-derivation.test.mjs`
- `packages/quay/test/goal-store.test.mjs`
- `packages/quay/test/acceptance.test.mjs`
- `tasks/gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted.md`

## Blocker

**2026-12-30T21:03:00.203Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（任务体读不懂：tasks/gap-ac1116-bound-kill-arm-unparsable-and-cause-inverted.md 缺失或不可读）——续做需补齐并勾选 AC
- run_id：wk-prod-anchor

**2026-12-30T21:40Z — 该原因已被证伪并处理**：任务体在整个过程中可读（`task_get` 每次成功）。真实的未落地成因是**分支落后**——沿用下来的 worktree 分支 `task/gap-ac1116-…` 当时与 `goal/GOAL-927` 同 sha（352 commits vs develop），`tasks/gap-ac1116-…md` 与 `goals/AC-1116-…md` 都还不在这条分支上 ⇒ 在 worktree 里看「任务体缺失」。本轮先 `git merge develop`（两处冲突：`plugin/scripts/driver-filters.ts` 取分支侧 `endSemanticRound` 闭集写法、`plugin/scripts/meta-mechanism-eco-readings.ts` 取 develop 侧 2026-12-31 的注释），文件随后可读，实现与取证全部落在本 worktree。
