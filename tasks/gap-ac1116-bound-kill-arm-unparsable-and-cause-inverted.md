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
- 判据写 `if(p.cause==="spawn")kills.add(id)`，消息是「SIGKILLed at its own bound」。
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

**⑤ 它自己违反它正在判定的规则。** 判据 spawn 子进程（`node -e`），但 `grep -c '^timeoutMs:' goals/AC-1116-*.md` = **0**；AC-1112（draft）要求的正是「spawn 的判据必须声明 timeoutMs」。一条标定界的臂本身没有界。

**为什么不是「改宽就绿」**：历史不可改写（AC-1072 在 60000 界上被杀 15 次、AC-1054 41 次），所以「任何历史界杀 ⇒ 红」是**不可满足**的读法。可满足且不改原意的读法是**撤回态**：每个界杀要么被记为 `not-evaluated`（今天已如此），要么已被一条高于该界杀**应用界**的声明撤回（AC-1072 60000→660000、AC-1054 60000→240000 今天成立）。判据必须把这条写成可证伪的谓词，并用红/绿两个对照证明它真能红 —— ⛔ 不许用「尾巴里没有」或「读不到 ⇒ 绿」的方式变绿（硬规则 3b）。

**闭合路径（本任务一并负责，不另立）**
1. 把 AC-1116 的 criterion 重锚成**存储后逐字可运行**的形态（重写后必须用 `goal show --json` 取出的值实跑验证），并给该记录声明 `timeoutMs`；
2. 让 kill 臂认 `timeout`（自有界杀）而非 `spawn`，并从全历史载体读（或委托 `goal-ac-cost-calibration-check.ts`，一个实现两个消费者，硬规则 5b），而不是 4MiB 尾巴；
3. 让「在自己的界上被杀」可计算：界杀事件在**两个** payload 写入点记录被应用的界，载体按派生版本失效重建，历史无应用界的行报独立取值「未记录」，⛔ 不得当通过也不得当违反。

<!-- dedup-ref -->
traceability only: 相邻载体 `tasks/gap-ac1087-goal-ac-cost-calibration-store-wide.md`（done，全店 60% / 未声明界杀臂）、`tasks/gap-ac1112-…`（draft 的写面拒绝规则）、`tasks/gap-ac1097-criterion-unrunnable-and-premise-expired.md`（needs-human，同类「判据不可运行」，属 GOAL-927 的另一条 AC）各自解决的是别的机制；`tasks/` 与 `goals/` 里没有任何任务以 `goal_ac: AC-1116` 登记过，本任务就是 AC-1116 自己那条臂的载体。

## AC

- [ ] ① AC-1116 的 criterion 在**存储形态**下可运行且自身有界：从 `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1116 --json --root .` 取出的 `.criterion` 原样交给 `bash` 执行，stderr 不含 `SyntaxError` / `Unexpected token`；且 `.timeoutMs` 是一个数字并有 `.timeoutMs ≥ 实测最长时长 / 0.6`（贴两个数，⛔ 不写字面量结论）。贴：取 criterion 的命令、执行退出码、stderr 首行、`.timeoutMs` 与实测时长。
- [ ] ② kill 臂认生产者的界杀词表 `timeout`、不认 `spawn`：在临时 git 副本（复制真实 `goals/` + 骨架台账）里造两行 GOAL-927 臂事件——一行 `verdict:"not-evaluated", payload:{cause:"spawn"}`，一行 `payload:{cause:"timeout"}` 且带应用界字段——判据对前者输出里 ⛔ 不得出现「killed at its own bound」，对后者 exit 1 且 stderr 具名该臂。贴两条运行的实际 stdout/stderr。
- [ ] ③ 读全历史而非定长尾巴：对 AC-1116 的 criterion 文本与其唯一委托脚本 `grep -cE '4 ?\* ?1024 ?\* ?1024|4194304|slice\(-400\)'` = 0；且载体不可用四态（absent / unreadable / torn / foreign-schema）各自 `exit 3` 且在 stderr `CAUSE=` 具名是哪一态。贴 grep 计数与至少一态的实际输出。
- [ ] ④ 界杀的应用界被记录在**两处** payload 写入点（`packages/quay/src/core/goal-store.ts` 的 `goal gate` 组装处、`packages/quay/src/core/goal-store-sweep.ts` 的 sweep 组装处）：单测断言「声明 90000ms 的臂被杀」的事件 payload 携带应用界 90000，「未声明臂被杀死」携带 `resolveAcceptanceTimeout` 给出的默认界值（⛔ 不在测试里另写字面量）。两个写入点各有断言（硬规则 5b）。贴测试文件、测试名与断言行。
- [ ] ⑤ 载体能区分「应用界」与「fold 时在编声明」：`declaredTimeoutMsAtKill` 的口径与其类型注释一致（或改名并新增应用界字段），且 `GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION` 已递增使旧载体重折；历史行没有应用界 ⇒ 独立取值（`null`/`"unknown"`），判据据此报「未记录」——既不通过也不违反。单测覆盖 declared / undeclared / unknown 三态。贴三态断言与递增后的版本值。
- [ ] ⑥ 撤回态谓词可满足且可证伪：判据在今天的真实 store 上给出确定读数（exit 0，或 exit 1 且具名具体臂），且对「界杀的应用界 ≥ 该臂当前声明」的 fixture exit 1。两次读数逐字贴出。⛔ 不得用「尾巴里没有」或「读不到 ⇒ 绿」满足。
- [ ] ⑦ 真实落地：真实 store 上 `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1116 --root .` 追加的 goal 事件，其 `criterion` 是新文本、`treeSha` 非空、`verdict` 不再是 `fail (SyntaxError)`。贴该行的 `timestamp` / `verdict` / `cause` / `durationMs` / `treeSha`。

## DoD

- [ ] 原 `expect` 的三件事在新判据里逐条可指到实现行（① 每臂最长实测 ≤ 声明界的 60%；② 无臂把「在自己的界上被杀」当判定；③ 载体读不出或零声明界 ⇒ exit 3），贴三行代码位置 + `expect` 文本未被改动的 diff 证据。
- [ ] 红/绿对照可复跑：至少一条红（构造的界杀臂或超 60% 臂）与一条绿（真实 store）对照，命令与输出逐字落进任务体，复制粘贴即得同一退出码。
- [ ] 旧 4 条 `SyntaxError` fail 之后的最近一条 AC-1116 事件不是 `fail`，且该记录不再缺 `timeoutMs`：贴该行与 `goal show AC-1116 --json` 的 `.timeoutMs`。
- [ ] 三态都退 3 或报「未记录」：坏载体 / 未知应用界 / 零声明界，⛔ 无一以 exit 0 收场（逐态贴输出）。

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
