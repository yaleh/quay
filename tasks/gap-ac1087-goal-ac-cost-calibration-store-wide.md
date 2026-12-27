---
id: gap-ac1087-goal-ac-cost-calibration-store-wide
title: AC-1087：goal AC 判据成本标定必须全店可持久读——400 行台账窗口令「被界杀死且未声明 timeoutMs」臂实测恒不可达（4 条
  AC 跨 GOAL-025/912/920 仍读绿），须建持久增量标定载体＋落 4 条声明＋窗口衰减反例
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1087
---
## Proposal

AC-1087（GOAL-920）要求：**任意 goal** 下，凡被闸门界杀死却未声明 `timeoutMs` 的 AC、或实测跑过自己界 60% 的 AC，都必须转红。本任务立案依据是 2026-12-27 在本检出实测的读数，不是转述：

- 台账规模：`.quay/gate-events.jsonl` = 308,931,479 字节；`gate:"goal"` 事件 973,651 条；带 `payload.durationMs` 的 AC **143** 个；有「被界杀死」事件（`verdict:"not-evaluated"` 且 reason 命中 `/timeout|SIGKILL|spawn/i`）的 AC **27** 个。
- AC-1087 记录自带的 criteria 取的是**台账 8MiB 尾 + 最近 400 条 goal 事件**。kill 事件在 goal 事件序列里的下标区间是 **375,530…969,668**，而 400 行窗口起点是 **973,251** ⇒ **落进窗口的 kill 事件 = 0**，该判据的 kill 臂结构上不可达。今天实跑得 `{"measured":138,"calibrated":true}` exit 0。
- 全量台账下臂①（killed ∧ 无 `timeoutMs`）确实有 **4** 条违反，且恰好分属三个**非 GOAL-918/927** 的 goal：AC-307（GOAL-025，1 次 kill，max 1253ms）、AC-927（GOAL-912，52 次，max 2048ms）、AC-930（GOAL-912，1 次，max 23338ms）、AC-1007（GOAL-920，1 次，max 14913ms）——四条 status 均为 `achieved`，均无 `timeoutMs`。臂②（实测 ≥60% 自界）今天 0 条。
- 第二个漂移：判据把默认界写成字面量 `60000`，而真实解析在 `packages/quay/src/domain/gate-run-options.ts`（`resolveAcceptanceTimeout`：record.timeoutMs > `QUAY_ACCEPTANCE_TIMEOUT_MS` > `DEFAULT_ACCEPTANCE_TIMEOUT_MS` = 60000）。两处字面量即硬规则 5b 的同族第二拷贝。
- 结论：AC-1087 今天的 exit 0 只说明「窗口内无违法」，不说明「全店有标定」；任何违法只要再积 400 条事件就退化成 pass —— 正是该 AC expect 明令禁止的「在 pass 与『未测量』之间静默摆动」。`tasks/` 里 `goal_ac: AC-1087` 零命中，无人认领。

<!-- dedup-ref -->
机制去重（步骤 2 / 2b）：同区域的既有任务均已完成且各自只覆盖**单条 AC / 单个 goal** —— `gap-ac1074-record-timeout-budget-never-declared`、`gap-ac1064-spawning-ac-undeclared-deadline` 都是 GOAL-927 域内的 record `timeoutMs` 声明；本任务要建的是**跨 goal 的全店标定读数**（新增持久载体 + 新检查器），机制不同。`task-granularity-advice.ts --touches` 对本文 Touches 返回 `peers: []`、`mentions: []`，无合并候选 ⇒ kept separate。

## Plan

1. **持久标定载体（derived state，gitignored）**：`.quay/goal-ac-cost-calibration.json`，形如
   `{schema, producedBy, ledgerBytesScanned, updatedAt, acs: {<AC-id>: {maxDurationMs, killCount, lastKillReason, declaredTimeoutMsAtKill, updatedAt}}}`。
   由既有写面在追加 gate 事件后**增量**更新：`packages/quay/src/core/goal-store-sweep.ts` 的两处 append 点（capability 拒绝路径写 `durationMs` 的那处、实测 `measuredMs` 那处）。单次成本 O(1)，与 309MB 台账大小无关；冷载体起手按**字节偏移续读**做一次可中断、可重入的全量 rebuild（⛔ 不是每轮重扫）。类型落在 `goal-store-types.ts`，`goal-store-ledger.ts` 作为台账派生读面的同族落点。
2. **全店检查器** `plugin/scripts/goal-ac-cost-calibration-check.ts`：扫 `goals/AC-*.md` 全部记录（**不按 `goal:` 过滤**，这是 AC 正文点名的「任意 goal」），界由 `resolveAcceptanceTimeout(record.timeoutMs)` 解析（⛔ 不写字面量 60000）。两条臂：①`killCount>0 ∧ 无 timeoutMs` ⇒ 红；②`maxDurationMs >= 0.6 × resolvedBound` ⇒ 红。载体缺席 / 不可解析 / `producedBy` 缺失 / 实测 AC 数为 0 ⇒ **exit 3 且 stderr 带 `CAUSE=`**，⛔ 绝不 exit 0（硬规则 3b）。输出 JSON：`{acRecords, measured, undeclaredKill, over60, bad:[...]}`。
3. **落 4 条声明**：按臂②的机械规则给 AC-307 / AC-927 / AC-930 / AC-1007 声明 `timeoutMs`（取该 AC 全量台账 `maxDurationMs` 的 ≥2 倍且 ≥60000 的整齐值），把测量基数写进提交。口径说明：这 4 条 kill 的 reason 是 spawn/SIGTERM 形状、不是真实成本超时 —— 本步只是把它们**被判定所依据的界显式声明出来**；kill 的成因不在本任务范围，⛔ 不得顺手改判据正文、改 status 或改 goal 归属。
4. **让 AC-1087 自己的判据读同一载体**：`goals/AC-1087-*.md` 的 criteria 把「8MiB 尾 + `slice(-400)`」换成读上述载体（两条臂的文字与阈值 60% / 无 timeoutMs 逐字保留，只换读数来源），经 goal 写面落地，并核 `git show develop:goals/...` 可取回。
5. **反例与衰减证明**：`plugin/test/goal-ac-cost-calibration-check.test.mjs` 五臂（正 / 衰减 / 负 / 未测量 / 臂②可假），其中衰减臂必须证明「同一条违法 + 500 条无关 pass 事件之后仍红」——这是对「静默摆动」的直接反证。新脚本按插件脚本登记面落地（capability-catalog 声明 + 任何 shipped-set ratchet 重锚）。

## AC

- [x] 1. `node --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` 在本检出 exit 0，输出 `measured >= 143`、`undeclaredKill: 0`、`over60: 0`、`acRecords >= 400`（证明扫全店而非子集）；贴命令与完整 JSON。→ Delivery §三.1
- [x] 2. 正臂：fixture 工作区造 1 条无 `timeoutMs` 的 goal AC + 1 条 `gate:"goal" / verdict:"not-evaluated" / reason:"gate spawn error: spawn timeout after 75000ms (SIGKILL)"` 的 goal 事件 ⇒ 检查器 **exit 1** 且点名该 AC id；贴命令、exit code 与输出。→ Delivery §三.2
- [x] 3. 衰减臂：在 AC2 的同一 fixture 上再追加 500 条无关 goal `pass` 事件后重跑 ⇒ **仍 exit 1 且仍点名同一 id**（窗口衰减不得把它读回 pass）；贴前后两次输出。→ Delivery §三.3
- [x] 4. 负臂：AC2 的同一 fixture 给该 AC 声明 `timeoutMs: 100000` ⇒ 检查器 **exit 0**。→ Delivery §三.4
- [x] 5. 未测量臂：删除/移走标定载体后重跑 ⇒ **exit 3** 且 stderr 含 `CAUSE=`（⛔ 不是 exit 0）；贴输出。→ Delivery §三.5
- [x] 6. 臂②可假：fixture 里一条 `durationMs: 40000` 且无 `timeoutMs` 的 AC ⇒ **exit 1**（40000 ≥ 0.6×60000=36000）；同一记录加 `timeoutMs: 100000` ⇒ **exit 0**；两条读数都贴。→ Delivery §三.6
- [x] 7. 默认界单源：`grep -cE '\b60000\b' plugin/scripts/goal-ac-cost-calibration-check.ts` = 0，且该文件确实 `import` 了 `packages/quay/src/domain/gate-run-options.ts` 的 `resolveAcceptanceTimeout`；贴 grep 计数与前 3 条命中。→ Delivery §三.7
- [x] 8. 4 条记录已声明：`grep -H '^timeoutMs:' goals/AC-{307,927,930,1007}-*.md` 各命中 1 行，且每值 ≥ ceil(该 AC 全量台账 `maxDurationMs` / 0.6)；贴 4 行声明 + 4 个测量基数。→ Delivery §三.8
- [x] 9. AC-1087 判据已换源：`grep -c 'slice(-400)' goals/AC-1087-*.md` = 0 且 `grep -c 'goal-ac-cost-calibration' goals/AC-1087-*.md` ≥ 1，两条臂的 60% / 无 timeoutMs 文字仍在；`git show develop:goals/AC-1087-*.md` 同样成立；贴两条 grep 与 `git show` 结果。→ Delivery §三.9（含 develop 半边的确切状态）
- [x] 10. 载体由真实生产路径产出（⛔ 不是只由 fixture 注入）：（a）冷载体对**真实台账**做一次 rebuild 后 `.quay/goal-ac-cost-calibration.json` 存在、`measured >= 143`、`producedBy` 非空、`ledgerBytesScanned` > 0；（b）跑一轮真实 `node --experimental-strip-types plugin/scripts/goal-driver.ts --root . --once` 之后该载体的 `updatedAt` / `ledgerBytesScanned` 前进（增量生产器确实接在真实 append 路径上）；贴命令、前后两份载体读数。→ Delivery §三.10
- [x] 11. 登记齐全：`bash plugin/scripts/capability-catalog.sh --json` exit 0，且其数组里存在 `{"file":"goal-ac-cost-calibration-check.ts","question":<非 null>}`；新测试文件被 `scripts/test.sh` 收进泳道（贴 `--for-task <本 task id>` 或全量运行里该测试的实际执行行）。→ Delivery §三.11

## DoD

- 检查器、载体增量生产路径、五臂测试三者同时存在，且第 10 条的读数来自**真实台账**跑过的 rebuild 与真实 `--once` 轮次（DIR-026 Reading A：载体由真实生产路径写出并被检查器读回；fixture 链必要不充分）。
- AC-1087 的判据在 store 端（`goals/AC-1087-*.md`）与 develop 上都读得到新来源，且两条臂的文字与阈值（60% 余量、无 `timeoutMs`）与原文逐字一致 —— **只换读数来源，不放宽判定**。
- 4 条被点名的 AC 各自 `timeoutMs` 已落盘并可 `git show develop:` 取回；`git diff` 里这 4 个文件只应出现新增的 `timeoutMs` 行（status、判据正文、goal 归属均未动）。
- 衰减臂（第 3 条）作为常驻测试存在：任何人把读数改回 bounded tail（窗口）或让载体停更，这条测试会红。
- 全量 `scripts/test.sh` 不因此变红；新脚本的 catalog 登记与 shipped-set ratchet 均已就位。

## Touches

- .gitignore
- packages/quay/src/core/goal-store-sweep.ts
- packages/quay/src/core/goal-store-ledger.ts
- packages/quay/src/core/goal-ac-cost-calibration.ts
- packages/quay/src/core/goal-store-types.ts
- plugin/scripts/goal-ac-cost-calibration-check.ts
- plugin/test/goal-ac-cost-calibration-check.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json
- goals/AC-307-产品层不再反向依赖上层-packages-plugin-或-experiments-的真实-import-边-0-由-i.md
- goals/AC-927-codex-mcp-从任意工作根连上-quay-spawn-initialize-校验.md
- goals/AC-930-codex-operator-契约不含生命周期权限-权限边界.md
- goals/AC-1007-goal-920-冻结后的旧报告必须保留并读为-stale-且一份报告只能使用单一完整-extraction-命名空间.md
- goals/AC-1087-每个-goal-ac-的判据成本都必须对它解析出的验收界标定-任意-goal-不只-goal-918-927-下-被闸门.md
- goals/AC-143-observe-ledger-close-driven.md
- goals/AC-272-滚动渠道-marketplace-dist-plugin-自证版本-要么带-dev-后缀自证非发布版-要么确实等于同名.md
- goals/AC-283-author-分支已推送到-origin-且是本地-author-的真实祖先-解决单点失效.md
- goals/AC-290-tasks-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-291-live-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-301-goal-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-338-测试与-smoke-scripts-test-sh-跑-kernel-转移-ready-pool-check-接线-边表.md
- goals/AC-340-预览运行分支代码-被求值树下登记在册且存活的-quay-serve-其入口文件-realpath-位于该树内-且其-we.md
- goals/AC-346-测试与-smoke-全绿-迁移不改变运行时语义-goal-driver-分片经-scripts-test-sh-全绿-且.md
- goals/AC-355-post-merge-生产验证-develop-尖端持有本刀全部结构改动-七个受影响测试文件回归全绿.md
- goals/AC-357-函数级可证伪契约-回归-applyneedshumantransition-的-accept-surfaced-fail.md
- goals/AC-358-post-merge-生产验证-develop-尖端持有本刀全部结构改动-两个受影响测试文件回归全绿.md
- goals/AC-904-演练-提供本-workspace-的-quay-serve-实例-其-doc-页列出演练记录-doc-904-并入前由预.md
- goals/AC-954-codebuddy-phase-0-的兼容与-mcp-路径测量可重复执行并保留真实读数.md
- goals/AC-1013-goal-923-的-role-carrier-必须显式声明-semantic-extractor-与-report-s.md
- tasks/gap-ac1087-goal-ac-cost-calibration-store-wide.md

## Delivery（2026-12-27，分支 task/gap-ac1087-goal-ac-cost-calibration-store-wide → develop）

### 一、立案读数在执行时重测（⛔ 未假定等于本文）

全量台账（`.quay/gate-events.jsonl`，成文时 **309,256,276 字节**；逐行 `JSON.parse` 后只留 `gate:"goal"`，bounded 内存）：

- goal 事件 **974,109** 条（立案后新增）；带 `payload.durationMs` 的 AC **143** 个；有「被界杀死」事件的 AC **27** 个；`goals/AC-*.md` **407** 条。
- kill 事件在 goal 事件序列里的下标区间 **375,531…969,672**，400 行窗口起点 **973,710** ⇒ **落进窗口的 kill 事件 = 0**。立案值（375,530…969,668 / 973,251）与此一致，差值是立案后新增事件。
- 全量台账、人口 = 有实测耗时的 AC：臂① **4** 条（AC-307 1 次/max 1253.2ms · AC-927 52 次/2048.1ms · AC-930 1 次/23337.9ms · AC-1007 1 次/14912.5ms），臂② **0** —— 与立案逐条一致。

### 二、执行时才看见的分歧：臂①的人口定义（因此多声明 15 条）

把臂①的人口从「有 `durationMs` 的 AC」换成「任意 kill 事件」后，同一台账的违反是 **19 条**，不是 4 条：

| 组 | 记录 | 证据形态 |
|---|---|---|
| 立案的 4 条 | AC-307 · AC-927 · AC-930 · AC-1007 | 有 measured cost + kill |
| 旧事件里的真·界杀 7 条 | AC-283 · AC-338（7 次）· AC-346（2）· AC-355 · AC-357（2）· AC-358 · AC-954（2） | `not-evaluated (timeout) … after 60000ms (killed)`，事件早于 `payload.durationMs` 字段存在 |
| spawn 失败 3 条 | AC-143 · AC-904 · AC-1013 | `spawn … SIGTERM` / `spawnSync ENOENT` |
| 自陈 not-evaluated 4 条 | AC-290 · AC-291 · AC-301 · AC-340 | `not-evaluated (declared): acceptance failed (exit 3)` |
| 证据轮自身留下的 1 条 | AC-272 | 第一次 `--once` 在 900s 处被 SIGTERM（只存在于本 task worktree 的台账副本） |

「有没有 `durationMs` 字段」当过滤 = **整批豁免最老的记录**，与本任务要消灭的窗口衰减是同一缺陷下降到字段层。而且 AC-2/AC-4 的 fixture 是 AC 正文逐字的 kill 事件（**不带** `durationMs`），只有无字段过滤的人口才可能「无声明 ⇒ 红 / 有声明 ⇒ 绿」。⇒ 臂① 采用无字段过滤，**19 条全部声明**（Plan 第 3 条的机械规则 `max(2×maxDurationMs, 60000)` 的整齐值 ⇒ 全部 `60000`；对没有耗时读数的记录，60000 正是其 kill reason 逐字写出的那个界）。点名 4 条是其中 4 条，读数见 §三.8。

### 三、AC 逐条读数

**§三.1（AC1）** 最终读数（载体由真实台账冷重建后）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
EXIT=0
{"acRecords":407,"measured":143,"judged":157,"undeclaredKill":0,"over60":0,"bad":[],
 "violations":[],"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":309256276,
 "carrierUpdatedAt":"2026-12-27T15:30:33.841Z","unreadableRecords":[],"orphanEntries":0}
```

声明落盘前的红基线（同一命令，证明确实扫全店而非子集）：`EXIT=1`，`{"acRecords":407,"measured":143,"undeclaredKill":4,"over60":0,"bad":[AC-1007,AC-307,AC-927,AC-930 … declares no timeoutMs]}`。

**§三.2（AC2 正臂）** fixture：`AC-9001` 无 `timeoutMs` + 1 条 `{gate:"goal", verdict:"not-evaluated", reason:"gate spawn error: spawn timeout after 75000ms (SIGKILL)"}`（⛔ 不带 `durationMs`，逐字就是 AC 写的那个事件形状）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root <fixture-ac2> --json
EXIT=1
{"acRecords":1,"measured":0,"judged":1,"undeclaredKill":1,"over60":0,
 "bad":["AC-9001 was killed at the gate bound (gate spawn error: spawn timeout after 75000ms (SIGKILL)) and declares no timeoutMs"]}
```

**§三.3（AC3 衰减臂）** 同一 fixture 追加 **500** 条无关 goal `pass` 事件（`durationMs` 各异、id 为 AC-9100…AC-9106），并经**生产生产者**（`openAcCostCalibration` 增量续读）重新产出载体：

```
[decay geometry] ledger lines=501 killRowInLast400=false     ← fixture 真的复现了缺陷几何
$ … --root <同一 fixture> --json
EXIT=1
{"acRecords":1,"measured":0,"judged":1,"undeclaredKill":1,"over60":0,
 "bad":["AC-9001 was killed at the gate bound (…) and declares no timeoutMs"]}
```

⇒ 500 条无关 pass 之后**仍 exit 1、仍点名 AC-9001**。常驻测试里这条臂还先断言 kill 行确实落在最近 400 行之外（否则测试自己会在一个「窗口也够用」的 fixture 上空转）。

**§三.4（AC4 负臂）** 同一 fixture + `timeoutMs: 100000`：`EXIT=0`，`{"acRecords":1,"measured":0,"judged":1,"undeclaredKill":0,"over60":0,"bad":[]}`。

**§三.5（AC5 未测量臂）** 移走载体：

```
EXIT=3
STDERR: NOT-EVALUATED: /tmp/ac1087-ac5-…/.quay/goal-ac-cost-calibration.json is absent, unparseable, or carries a foreign schema
        CAUSE=carrier-missing-or-unreadable
```

另两条同族 exit 3（常驻测试覆盖）：`CAUSE=carrier-producedby-missing`（producedBy 空 ⇒ 来源不可信）、`CAUSE=no-judged-ac`（无主体 ⇒ 空分母不是标定）。

**§三.6（AC6 臂②可假）** `durationMs: 40000` 且无 `timeoutMs` ⇒ `EXIT=1`，`{"measured":1,"over60":1,"bad":["AC-9004 measured 40000ms against the default bound (no timeoutMs declared) — 67% of its own bound"]}`；同一记录加 `timeoutMs: 100000` ⇒ `EXIT=0`，`{"measured":1,"over60":0,"bad":[]}`。

**§三.7（默认界单源）** `grep -cE '\b60000\b' plugin/scripts/goal-ac-cost-calibration-check.ts` = **0**（前 3 条命中：无）；文件 `import { resolveAcceptanceTimeout } from "../../packages/quay/src/domain/gate-run-options.ts";`（第 40 行），判定点为 `resolveAcceptanceTimeout(rec.declaredTimeoutMs ?? undefined, env).timeoutMs`（第 203 行）。

**§三.8（4 条点名记录）** 声明均为 `timeoutMs: 60000`（store 写面提交：`goals: AC-<id> field:timeoutMs by cli:…`，每提交只动一个文件、只加一行）：

```
goals/AC-307-…md:timeoutMs: 60000     maxDurationMs=1253.2   ceil(max/0.6)=2089    killCount=1
goals/AC-927-…md:timeoutMs: 60000     maxDurationMs=2048.1   ceil(max/0.6)=3414    killCount=52
goals/AC-930-…md:timeoutMs: 60000     maxDurationMs=23337.9  ceil(max/0.6)=38897   killCount=1
goals/AC-1007-…md:timeoutMs: 60000    maxDurationMs=14912.5  ceil(max/0.6)=24855   killCount=1
```

（60000 ≥ 每个 ceil(max/0.6)，也 ≥ 2×maxDurationMs；对 4 条都等于「本来就生效的默认界」⇒ 声明是**显式化**，不是放宽或收紧。）

**§三.9（AC-1087 判据换源）** 经 store 写面落地（提交 `goals: AC-1087 field:criterion by cli:…`，1 file changed）：

```
$ grep -c 'slice(-400)' goals/AC-1087-*.md                → 0
$ grep -c 'goal-ac-cost-calibration' goals/AC-1087-*.md   → 2
$ grep -c '60%' goals/AC-1087-*.md                        → 4
$ grep -c 'no timeoutMs' goals/AC-1087-*.md               → 1
$ git show HEAD:goals/AC-1087-*.md  → criterion 逐字含这两条臂的文字与 60% / no-timeoutMs 阈值，
   读数来源改为 .quay/goal-ac-cost-calibration.json，执行体是
   node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
```

⚠️ **`git show develop:goals/AC-1087-*.md` 半边**：本工作树**不能**改 develop，develop 目前仍是旧判据；它的新判据由本任务的 fan-in ff-merge 带入（`develop` fast-forward 到本分支尖端，落地的是同一个 blob）。⇒ 这一半在 fan-in 之后才成立，执行时如实记录，⛔ 不写成「已在 develop 观测到」。落地后重跑命令即可核对。

**§三.10（真实生产路径）**

(a) **冷载体 + 真实台账 rebuild**（真实生产路径：`quay goal check --stale-pass --sweep --budget 0`，即 goal driver 每轮 pass 1c 自己调的那条命令；`--budget 0` 只做 catch-up/rebuild，不跑 criterion）：

```
$ rm -f .quay/goal-ac-cost-calibration.json
$ env -u QUAY_GOAL_ACCEPTANCE_ACTIVE node --experimental-strip-types packages/quay/bin/quay.ts \
    goal check --stale-pass --sweep --budget 0 --root .        # 11.9s
CARRIER {"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":309256276,
         "skippedLines":1,"entries":157,"updatedAt":"2026-12-27T15:30:33.841Z"}
```

(b) **一轮真实 `goal-driver.ts --once` 让载体前进**（`--spawn-cap 0` 只为不 spawn LLM 立案 agent，`--criteria-concurrency 4` 是既有并行旋钮；轮内 `frozenSweep` 实测 durationMs=17571）：

```
BEFORE {"updatedAt":"2026-12-27T14:45:07.257Z","ledgerBytesScanned":309118537,
        "producedBy":"goal-store:ledger-rebuild","entries":157}
AFTER  {"updatedAt":"2026-12-27T15:08:58.251Z","ledgerBytesScanned":309241793,
        "producedBy":"goal-store:append-hook","entries":163}
```

⇒ `updatedAt` 与 `ledgerBytesScanned` 双双前进，且 `producedBy` 从 `ledger-rebuild` 变成 `append-hook`：**增量生产器确实接在真实 append 路径上**。前后两份载体快照留存于 `.quay/ac1087-evidence/carrier-{before,after}-once.json`。

**§三.11（登记）**

```
$ bash plugin/scripts/capability-catalog.sh --json          → EXIT=0，数组 504 项，
  {"file":"goal-ac-cost-calibration-check.ts","question":"<784 chars, 非 null>"}
$ bash scripts/test.sh --for-task gap-ac1087-goal-ac-cost-calibration-store-wide --allow-thin
  → EXIT=0  (417 tests / 0 fail)
  + plugin/test/goal-ac-cost-calibration-check.test.mjs            ← 被收进泳道
  ✔ arm ① — a killed AC that declares no timeoutMs is RED and is named
  ✔ decay arm — 500 unrelated pass events later the violation is STILL red (no window decay)
  ✔ append hook — the O(1) producer folds the same row to the same verdict as the rebuild
  ✔ arm ① negative …  ✔ 三条 unmeasured arm …  ✔ arm ② ×2      （10/10 绿）
```

`worker-driver --verify-run` 独立复核同一支 scoped 门：`{"exitCode":0,"wallMs":74110,"classification":"green","mustFix":[],"failures":[]}`（无 must-fix ⇒ 未需要 `--verify-rerun`）。

shipped-set ratchet：本轮**不动** `plugin/shipped-set-baseline.json` —— 该 ratchet 的两个轴（forbidden 三轴与 artifact totals）只在**真实构建产物**上读，新增一个 plugin 脚本不改变 forbidden 读数；重锚留给发布 gate（`verify-plugin-channel-assertions.ts`）。

### 四、两处必须先说的副产物（都已处理，⛔ 不留进 develop）

1. **证据轮在 worktree 内的 goal 状态翻转**：为 AC-10(b) 跑的那一轮真实 driver 顺手落了 `AC-1085 draft→active`、`AC-1077 active→achieved` 两个 store 提交。它们不是本任务的改动（生产 driver 在 canonical 根系上会各自重做），已按 develop 内容原样回退（提交 `goals: 回退本任务证据轮…`），因此本分支的 `git diff develop...HEAD` 只含本任务该动的东西。
2. **台账里一条真实的写入交错坏行**：`.quay/gate-events.jsonl` 第 855,190 行是 `{"id":"4{"id":"91e56b78-…` —— 两个写者交错（M161 单写者约束被破）留下的损坏行。它让 `scanGoalLedger` 返回 false ⇒ 生产上 `goal check --stale-pass` 现在读 `NOT-EVALUATED（no actor=goal-sweep …）`。本任务的载体对这类坏行**计数跳过而不是丢弃整段**（`skippedLines:1`），所以标定读数不受影响。损坏行本身不在本任务范围，仅记录。

### 五、实现要点（为什么是这个形状）

- **载体不是窗口**：`ledgerBytesScanned` 是**续读点**，冷载体一次可中断 rebuild、之后 O(1) 追加；`maxDurationMs` 的「未测量」是 `null` 不是 `0`。
- **一个读数、两个生产者**：rebuild 与 append-hook 共用同一折叠函数；两条 append 钩子与写进台账的事件共用**同一个时钟读数**（第二次读时钟必然导致载体与它派生的台账对不上）。常驻测试里有一臂断言 hook 与 rebuild 同判。
- **catch-up 放在 `picked===0` 提前返回之前**：空轮也要把别的写者（`goal gate` / MCP `goal_gate` / 修订空跑）写的行折叠进来，否则静默小时的载体就冻住。声明查找是**惰性**的，steady-state 空轮不额外付 store 读。
- **衰减臂抓到的真 bug**：`fs.readSync(fd, buf, 0, n, null)` 永远从字节 0 读 ⇒ 续读把整段台账再折叠一次（killCount 1→2）。改为显式 `readPos`。

### 六、ADR-007 暗轴

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 edges=2617 files=805（evaluated=true, verdict.ok=true）
- L_G：该轴仍暗,理由:archguard 不在本机 PATH（archguard-runner 头注释自陈），环/重复抽象读数本机取不出，本轮不作数值声明。

### 七、第二轮（2026-12-28）：上一轮为何没落地，以及本轮的两处修正与重测

上一轮的 fan-in 在 suite 一个测试都没起跑前就红（`exited-not-landed`，见文末 `## Blocker`）：
`rhythm-consumer-check(exit=1)`，判据1 判词
`goal-ac-cost-calibration-check.ts: no-call-site (non-按需 cadence declared, nothing runs it)`。

根因不是检查器本身，而是**登记栏位说了假话**：新检查器被写成「每轮」，而 task 层的严格调用面
（`scripts/test.sh` / `runner-static-gate.ts` / `orchestration|plugin/loop/*-tick-core.md`）里没有任何调用点。
它真实的接线在 **goal 层**：`goals/AC-1087-*.md` 的 criterion 本体在每个 goal 轮执行它
（exit 1 ⇒ AC-1087 转红；exit 3 ⇒ 经 `verdictFromAcceptance` 记 `not-evaluated (declared)`）。
按 `rhythm-consumer-check` 自己的判据，非按需机制要么有严格面调用点、要么如实声明「按需 + 谁按」——
本任务属于后者。

两处修正（本轮两个提交）：

1. **栏位如实化**：`capability-catalog-declarations.json` 里该脚本 `cadence` 每轮 → **按需**，并补
   `CONSUMER` 行：谁按（AC-1087 criterion / 人或会话）、三态退出码各是什么、机械消费者是常驻测试，
   以及**为什么刻意不登记进 `run_static_checks`** —— 它读的是 gitignored 的 goal 层载体，
   塞进 task 层套件会让无关任务的 suite 依赖 goal 层运行时态（这正是「无辜任务被判红」的那类耦合）。
   修后 `rhythm-consumer-check --root .`：**EXIT=0**，判据1 `250 judged / 0 violation`、
   判据2 `247 judged / 0 violation`、判据3 `5 judged / 0 violation`（判据4 为 report，不参与门）。
2. **墙钟单源**：两处 append 点原先各自再读一次 `new Date()`，于是载体的派生行（`lastKillAt`/`updatedAt`）
   与它声称复制的那条台账事件最多差 1ms。改为每处只读一次（`refusalAt` / `appendedAt`），
   同一字符串同时写进台账事件与载体行 —— 与既有的「ONE clock for both readings」（`durationMs`
   早已共用 `refusedDurationMs`/`measuredMs`）同一纪律。

本轮重测（⛔ 未照抄 §三 / §三.10 的旧读数；凡复跑的都写本轮读数）：

| AC | 本轮读数 |
|---|---|
| 1 | `… goal-ac-cost-calibration-check.ts --root . --json` → **EXIT=0**，`{"acRecords":407,"measured":143,"judged":157,"undeclaredKill":0,"over60":0,"bad":[],"violations":[],"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":309317333,"carrierUpdatedAt":"2026-12-27T16:09:42.729Z","unreadableRecords":[],"orphanEntries":0}` |
| 2–6 | `node --test plugin/test/goal-ac-cost-calibration-check.test.mjs` → **10/10 绿**（arm① 正 / 衰减 / 负×2、未测量×3、臂②×2、append hook），逐条形状与 §三.2–§三.6 一致（未测量臂三条 `CAUSE=`：`carrier-missing-or-unreadable` / `carrier-producedby-missing` / `no-judged-ac`） |
| 7 | `grep -cE '\b60000\b' plugin/scripts/goal-ac-cost-calibration-check.ts` = **0**（无命中）；`import { resolveAcceptanceTimeout }` 在 :40，判定点 `resolveAcceptanceTimeout(rec.declaredTimeoutMs ?? undefined, env).timeoutMs` 在 :203 |
| 8 | 4 行 `timeoutMs: 60000` 均在盘；本轮从载体重算基数：AC-307 max=1253.2 / ceil(max/0.6)=2089；AC-927 2048.1 / 3414；AC-930 23337.9 / 38897；AC-1007 14912.5 / 24855 ⇒ 60000 全部 ≥ 各自门槛 |
| 9 | `slice(-400)`=**0**、`goal-ac-cost-calibration`=**2**、`60%`=**4**、`no timeoutMs`=**1**（store 端成立）。`develop` 半边仍待 fan-in ff-merge —— 与 §三.9 的 ⚠️ 同一状态，⛔ 不写成「已在 develop 观测到」 |
| 10(a) | 重测：`rm -f .quay/goal-ac-cost-calibration.json` → `env -u QUAY_GOAL_ACCEPTANCE_ACTIVE node --experimental-strip-types packages/quay/bin/quay.ts goal check --stale-pass --sweep --budget 0 --root .`（**12.07s**，真实生产台账 **309,316,983** 字节，worktree 内经 symlink 只读消费）→ `{"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":309317333,"skippedLines":1,"entries":157,"updatedAt":"2026-12-27T16:09:42.729Z"}` |
| 10(b) | **沿用** §三.10(b) 记录的那一轮真实 `goal-driver.ts --once`（BEFORE/AFTER 两份载体快照留存于 `.quay/ac1087-evidence/carrier-{before,after}-once.json`）。本轮改动只统一了墙钟读数、不动 append 路径语义，且再跑一次 `--once` 会重演「证据轮顺手翻转 goal 状态」的副产物（上一轮已回退过两次），⇒ 不重复跑，读数按记录沿用并说明来源 |
| 11 | `bash plugin/scripts/capability-catalog.sh --json` → **EXIT=0**，数组 **504** 项，`{"file":"goal-ac-cost-calibration-check.ts","question":"…"(非 null)}`；scoped 门日志里 `+ plugin/test/goal-ac-cost-calibration-check.test.mjs` 被收进泳道，10 臂全绿 |

门的读数（driver fan-in 跑的是同一支）：

```
$ bash scripts/test.sh --for-task gap-ac1087-goal-ac-cost-calibration-store-wide --allow-thin
EXIT=0   ℹ tests 417  ℹ pass 417  ℹ fail 0   (13.6s)
```

⚠️ 该门第一次跑是 **EXIT=3 `PREBUILT_DIST_STALE`**（dist 比 `goal-store-sweep.ts` 旧）——
在 worktree 内做真实 build（`packages/quay/scripts/build-dist.mjs` → `packages/quay-native/scripts/build-dist.mjs`
→ `plugin/scripts/sync-vendor.sh --sync-dist`）后复跑才绿。⛔ 不是放宽门，是补产物。

```
$ node --experimental-strip-types plugin/scripts/worker-driver.ts --verify-run --task … --worktree …
{"exitCode":0,"wallMs":74108,"classification":"green","mustFix":[],"failures":[]}   ← 无 must-fix ⇒ 未需要 --verify-rerun
$ node … registry-bare-filename-scan.ts --check --root <worktree>
EXIT=0   PASS: … none in dead set (after=15)
$ node … anti-drift-touches-check.ts --task … --worktree <worktree> --merge-target develop
EXIT=0   ANTI-DRIFT OK: 27 actual file(s), all within declared Touches (29 glob(s))
```

（`--verify-run` 此前还有两次：第一次被本轮主动中止——当时手上还有未提交的改动，跑出来不可归因；
第二次 `exitCode:3 / not-evaluated` 就是上面的 `PREBUILT_DIST_STALE`。三次都记在这里，⛔ 不挑好看的那次。）

**`## Blocker` 段的去留**：段保留到 fan-in 落地为止 —— 它是上一轮的真实记录，由 `worker-driver`
在 `finalState === "completed"` 时经 `upsertBlockerSection(body, null)` 机械清除（`worker-driver.ts:2845`），
⛔ 不由本会话手工删（删了就等于把「上一轮为何没落地」这条证据抹掉）。


### 八、第三轮（2026-12-28）：上一轮 suite 红的真因与修正 —— 新载体迁出 ledger 模块

上一轮 fan-in 在 suite 阶段红：`packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs`
RATCHET 2 报 `modules over the 400-line target: [{"m":"goal-store-ledger.ts","n":530}]`。

真因不是那支测试，是本轮实现把 344 行载体代码**追加进了** `goal-store-ledger.ts`（183 → 529 行）。
RATCHET 2 是 `gap-routine-architecture-analysis-god-function-creategoalstore` 立下的**棘轮**：
`createGoalStore` 拆出来的每个模块都必须 < 400 行，**抬棘轮必须是同一提交里刻意的代码改动**。
⇒ 把新载体迁到自己的模块，而不是抬棘轮（抬棘轮等于把「拆开」这件事慢慢撤回）。

修正（本轮）：

- 新增 `packages/quay/src/core/goal-ac-cost-calibration.ts`（369 行）：载体路径/读写、折叠函数、
  续读扫描、`openAcCostCalibration`、`recordAcCostEvent` 全部搬过去；文件头写清「为什么是自己的模块」。
- `goal-store-ledger.ts` 回到 188 行，只保留它原本的两次台账派生读（`gateTails` / `ledgerEvidenceMap`），
  从新模块 `import { GOAL_LEDGER_CHUNK_BYTES, type GoalLedgerRow }`。
- 三个消费者改 import 源：`goal-store-sweep.ts`（append 钩子）、`plugin/scripts/goal-ac-cost-calibration-check.ts`、
  `plugin/test/goal-ac-cost-calibration-check.test.mjs`。**语义零改动**（纯搬移 + 改 import 路径）。

本轮读数（⛔ 未照抄上文任何一行）：

```
$ node --test packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs
EXIT=0   ℹ tests 6  ℹ pass 6  ℹ fail 0
         ✔ RATCHET 2 — every extracted sub-surface module is < 400 lines     ← 上一轮红的那条
$ node --no-warnings --experimental-strip-types --test plugin/test/goal-ac-cost-calibration-check.test.mjs
EXIT=0   ℹ tests 10  ℹ pass 10  ℹ fail 0      （搬移后五臂 + 未测量三态 + append hook 逐条同判）
$ node --no-warnings --experimental-strip-types --test packages/quay/test/goal-store.test.mjs
EXIT=0   ℹ tests 107  ℹ pass 107  ℹ fail 0    （store 的合成面不因搬移而变）
$ wc -l packages/quay/src/core/goal-store-ledger.ts packages/quay/src/core/goal-ac-cost-calibration.ts
  188 …/goal-store-ledger.ts
  369 …/goal-ac-cost-calibration.ts
```

**本轮的整门读数（搬移之后重测，⛔ 不照抄第 1b/1c 之前的读数）：**

```
$ bash scripts/test.sh --for-task gap-ac1087-goal-ac-cost-calibration-store-wide --allow-thin
EXIT=0   ℹ tests 417  ℹ pass 417  ℹ fail 0   (13.4s)        ← scoped 门
$ node --experimental-strip-types plugin/scripts/worker-driver.ts --verify-run --task … --worktree …
{"exitCode":0,"wallMs":79122,"classification":"green","mustFix":[],"failures":[]}   ← 无 must-fix ⇒ 未需要 --verify-rerun
$ bash scripts/test.sh --static-checks
EXIT=0                                                       ← 全量 CODE 类静态门（上一轮第 1 轮红的就是这里）
$ node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task … --worktree … --merge-target develop
EXIT=0   ANTI-DRIFT OK: 29 actual file(s), all within declared Touches (30 glob(s))
$ node … plugin/scripts/registry-bare-filename-scan.ts --check --root <worktree>
EXIT=0   PASS: … none in dead set (after=15)
$ node … plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
EXIT=0   {"acRecords":407,"measured":143,"judged":157,"undeclaredKill":0,"over60":0,"bad":[],"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":309317333,…}
```

⛔ 本会话**没有**自己跑全量 suite（那是 fan-in 的步骤）；上一轮红的那条测试是**单独**跑绿的
（6/6），本轮的判断依据是它 + `--static-checks` + scoped 门三者，而不是「我猜全量会绿」。

## Blocker

**2026-12-27T17:01:36.615Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: modules over the 400-line target: [{"m":"goal-store-ledger.ts","n":530}] [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：34af1783-ba37-403a-922d-14514296b136
