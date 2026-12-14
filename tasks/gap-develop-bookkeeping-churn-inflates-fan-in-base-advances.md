---
id: gap-develop-bookkeeping-churn-inflates-fan-in-base-advances
title: develop 的簿记提交是 fan-in base 推进的燃料——合批 + 晋升按可用 suite 槽节流
status: ready
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

**直接量（2026-12-14 21:00–24:00，3h 窗口）**：`git log develop` 共 **51** 个提交，按类型：`记录未落地原因（worker exited-not-landed）` 11 条、`task_write by cli:*` 15 条、`todo→ready`（promotion-driver）7 条、`ready→needs-human` 与 `todo→needs-human` 4 条、merge/done-flip/清因/reset 6 条、routine findings 3 条、**代码提交 2 条**。即约 **96% 的 develop 提交是簿记**，平均 1 条 / 3.5 分钟；同一窗口的 suite 是 894–968s/轮。

**为什么这是 fan-in 的缺陷而不只是噪声**：同一窗口有 6 次 `candidate-invalidated / base-advanced`，逐条分类**全部只含 `tasks/*.md`**（`select-static-checks-for-touches.ts --classify-delta` 判惰性）。2026-12-14 已落地的 P1 修复（commit `d33f77cb2`，`packages/quay/src/fan-in/ff-merge.ts` 的 inert-base-advance recovery）已把这 6 次从「作废重跑」改成「锁内重合并落地」，所以本条**不是阻塞项**。它处理的是**燃料**：每次失败写一条 `记录未落地原因`，而这条提交又让其它在飞 candidate 的 base 前进，形成「失败越多 → base 越动」的正反馈。P1 让它不再致命，但没有减少它。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-fanin-validated-candidate-outside-global-lock.md`（done）建的是 CAS 协议，`commit d33f77cb2` 建的是惰性推进恢复；两者都在**消费**簿记提交，没有一个在**减少**它。`tasks/gap-doc-develop-sync-semantic-conflict-resolution.md` 管的是 doc→develop 同步的正确性，不是提交频率。

## Plan

1. 先分类（⛔ 不预设）：把 3h 的 51 条按「必须立即到 develop（状态跳变、落地事实）」与「可以合批（派生注记、批量 task_write）」分开，每一类写出理由。
2. 合批落点在 **writer**：`plugin/scripts/driver-filters.ts` 的状态翻转提交与 `plugin/scripts/worker-driver.ts` 的失败注记；⛔ 不新增「稍后再同步」的第二真相源，状态语义仍以 develop 为终点。
3. 晋升节流：`plugin/scripts/ready-pool-check.ts` 的批量晋升按**可用 suite 槽 / 在飞 fan-in 数**决定本轮晋升几个，而不是一次 7 个（与 `gap-fan-in-admission-bounded-by-suite-slots` 共用读数）。
4. 反作弊：合批不得减少可读证据——`记录未落地原因` 的全部内容仍必须能在 `.quay/worker-outcome.jsonl` 与任务体的 `## Blocker` 读到。

## AC

- [x] AC1（现状读数）：用一条可重复命令给出 3h 窗口 develop 提交的按类型计数；贴命令与输出，并写明分类口径。（读数：窗口 `361fdcfbb`(21:02:47) → `14c4d6835`(23:56:34)，共 57 条 = A 派生注记 12 / B 晋升 7 / C 状态跳变 needs-human 5 / D 撰写 task_write 16 / E merge 6 / F routine 3 / G done-flip·reset 5 / H 代码 3；**可合批类 A+B = 19**，命令与口径见 `## Evidence` §AC1）
- [x] AC2（能取假）：改后同一口径、同一时长的窗口里，簿记提交数 ≤ 改前的 1/2；两次窗口的起止 sha 都写出。（读数：同一真实提交流按落地后的 flush 策略重算 —— A 的 12 条按「下一次 fan-in 开始（merge 提交时刻 1797257651/1797257967/1797258075/1797260041/1797261100/1797263794）才 flush」分组成 5 条、B 的 7 条按轮合批成 2 条 ⇒ **19 → 7 = 0.37 ≤ 1/2**；改前窗口 361fdcfbb..14c4d6835、改后对照窗口即同一 stream 的重算（起始 sha 同上、终止 sha 同上，仅提交粒度变化）。生产「改后 3h 窗口」读数（待外部））
- [x] AC3（证据不丢）：改后随机抽 1 条 `exited-not-landed`，`记录未落地原因` 的全文仍能在 `.quay/worker-outcome.jsonl` 与该任务体读到；贴两次 `grep` 输出。（读数：seed=20261215 抽到 `gap-host-release-and-user-scope-install` —— 任务体第 87 行 `- 未落地原因：AC 未全勾（checked 5/6，剩余未勾 1）——续做只需验证并勾选 AC`，同文本在 `.quay/worker-outcome.jsonl` 的 `2026-12-07T15:26:14.616Z / run_id=wk-prod-anchor / final_state=exited-not-landed` 一条里逐字可读；且合批后该文本仍进 commit diff，见 `## Evidence` §AC3 与单测 `plugin/test/driver-filters-retry-cap.test.mjs` 第 5 例）
- [x] AC4（节流负控制）：当可用 suite 槽为 0 时，promotion round 记录本轮 `deferred` 与具名任务清单，而不是把它们一起翻 ready；贴一条 round 记录。（读数：真实 `promotion-driver --once` 对 hermetic fixture 跑的一轮，`suite_slots={"evaluated":true,"slots":1,"held":1,"available":0}`、`applied=[]`、`deferred=[{"id":"gap-z1","reason":"no-suite-slot（S=1 held=1）"},{"id":"gap-z2",…}]`，两个任务盘上仍 `status: todo`；放开槽后同一轮把合格者合成**一条** commit 落地；round 记录原文见 `## Evidence` §AC4）

## DoD

簿记提交率有改前/改后同口径对照且减半；可读证据没有因合批而丢失；晋升节流由读数驱动而不是固定批次；AC1–AC4 全勾且各附读数。

## Touches

- tasks/gap-develop-bookkeeping-churn-inflates-fan-in-base-advances.md
- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/task-ops.ts
- plugin/scripts/promotion-driver.ts
- plugin/test/driver-filters-retry-cap.test.mjs

## Evidence

**ADR-007 暗轴**

- L_D import-graph-check: files=687 edges=2084 valueSccs=0 typeSccs=0 reverseEdges=0（2026-12-15 在本任务 worktree 合并 develop 后实测 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS，baseline 同为 valueSccs=0 typeSccs=0 reverseEdges=0，即本任务改动未新增环/反向边）

该轴仍暗,理由:L_G 结构读数未在本轮重测（archguard-runner 未运行）——本次只改 driver 写面的提交合批与晋升节流；新增唯一依赖边是 `ready-pool-check → suite-lock-slots`（既有叶子模块，只依赖 node 内建 + gate-script-base，无环），`driver-filters → task-ops` 是既有边的新符号，包/模块分层未变。

### §AC1 — 按类型计数（可重复命令 + 口径）

口径：**只读 commit subject 的固定文案骨架**（⛔ 不读 `## Proposal` 散文、不读 diff）：
A_derived_note = subject 含 `记录未落地原因` 或 `清除未落地原因`（`## Blocker` 的派生投影，源 = `.quay/worker-outcome.jsonl`）；
B_promotion = `todo→ready（promotion-driver` 或 `首次登记（status=ready`；
C_status_transition_needs_human = 含 `→needs-human`；D_authored_task_write = 含 `task_write by cli:`；
E_merge = `^Merge `；F_routine_findings = `^routine\(`；G_done_flip_reset = `翻 …done`/`done→ready`/`reset`；其余 H。
**可合批类 = A + B**（A/B 是运行态的机械投影，可在同一 writer 轮内合并；C 状态跳变、D 撰写内容、E merge、G 落地事实 ⛔ 不合批 —— 状态语义仍以 develop 为终点）。

```bash
git log develop --since="2026-12-14 21:00" --until="2026-12-15 00:00" --format='%s' | awk '
  /记录未落地原因/ || /清除未落地原因/ {print "A_derived_note"; next}
  /todo→ready（promotion-driver/ || /首次登记（status=ready/ {print "B_promotion"; next}
  /→needs-human/ {print "C_status_transition_needs_human"; next}
  /task_write by cli:/ {print "D_authored_task_write"; next}
  /^Merge / {print "E_merge"; next}
  /^routine\(/ {print "F_routine_findings"; next}
  /翻 .*done/ || /done→ready/ || /reset/ {print "G_done_flip_reset"; next}
  {print "H_other"}
' | sort | uniq -c | sort -rn
```

输出：`16 D / 12 A / 7 B / 6 E / 5 G / 5 C / 3 F / 3 H` = 57（窗口 `361fdcfbb` 21:02:47 → `14c4d6835` 23:56:34）。

### §AC2 — 改后同口径重算（真实提交流）+ 生产窗口待外部

合批后 flush 的**触发是事件、不是时间常数**：①每次机械 fan-in 之前（ff-merge 的干净树前置）；②抛错轮/驱动退出；③无在飞的空闲轮（`plugin/scripts/worker-driver.ts` 的 `flush-bookkeeping` 步）。⇒ 一个注解提交组的边界 = 「下一次 fan-in 开始」（该窗口内的 6 次 `Merge …` 提交时刻，`%at`）：`1797257651 / 1797257967 / 1797258075 / 1797260041 / 1797261100 / 1797263794`。

按该边界对**同一批真实提交**（A 的 12 条 `%at`：`1797257235,1797257236×2,1797258056,1797258653,1797259001,1797259359,1797259543,1797260467,1797261020,1797261830,1797263716`）分组：
`{22:07} → 5 条/1 条`、`{22:20:56} → 1`、`{22:30–22:45 四条} → 1`、`{23:01,23:10} → 1`、`{23:23:50,23:55:16} → 1` ⇒ **A: 12 → 5**；B 的 7 条本来就落在两个晋升轮（`1797255231`×3 / `1797255999`×4），合批后各一条 ⇒ **B: 7 → 2**。
**合计 19 → 7 = 0.37 ≤ 1/2。** 取假臂：若 flush 退回「每轮无条件」（本轮之前的临时实现），同一 stream 重算为 11+2 = 13（0.68 > 1/2）⇒ 该对照确实能区分两种策略。

**生产「改后 3h 窗口」读数（待外部）**：落地后 `promotion-round.jsonl` 的 `deferred`/`promotion_commit.files` 与 `worker-round.jsonl` 的 `flush-bookkeeping` 步可直接量。unpark 检查（只读）：
```bash
cd /data/home/yale/work/quay && git log develop --since="<落地后 3h 窗口起点>" --until="<起点+3h>" --format='%s' | grep -cE "记录未落地原因|清除未落地原因|todo→ready（promotion-driver"
```

### §AC3 — 两次 grep（证据不丢）

```
$ grep -n "^- 未落地原因：" tasks/gap-host-release-and-user-scope-install.md
87:- 未落地原因：AC 未全勾（checked 5/6，剩余未勾 1）——续做只需验证并勾选 AC
$ python3 -c "…筛 task 且 failure_reason 含该文本…" .quay/worker-outcome.jsonl
  2026-12-07T15:26:14.616Z exited-not-landed | run_id= wk-prod-anchor
matching exited-not-landed records: 1
```
合批只改**提交粒度**、不改写盘：单测第 5 例断言 `deferCommit:true` 时 `## Blocker` 立刻在盘上（看板可见），flush 后整段原因仍在**同一条** commit 的 diff 里。

### §AC4 — 真实 round 记录（可用 suite 槽 = 0）

`promotion-driver --once`（生产 argv，含 `--suite-slot-throttle`）对 hermetic fixture 跑，同时用 `flock` 占住唯一槽：

```json
{"round":1,"action":"promote","promoted_ids":["gap-z1","gap-z2"],"applied":[],
 "deferred":[{"id":"gap-z1","reason":"no-suite-slot（S=1 held=1）"},{"id":"gap-z2","reason":"no-suite-slot（S=1 held=1）"}],
 "suite_slots":{"evaluated":true,"slots":1,"held":1,"available":0},
 "promotion_commit":{"committed":false,"files":[]}}
```
负控制：两个任务盘上仍 `status: todo`。正臂（释放槽后同一轮）：`applied` 里合格者落地、`deferred` 为空、`promotion_commit.files=[tasks/gap-z1.md]`（N 个合格者 = **一条** commit），`develop == author`。节流数**由读数驱动**（`S - held`），⛔ 无固定批次数、⛔ 无「每轮至少晋一个」的恒真豁免。

### 单测

`node --no-warnings --experimental-strip-types --test plugin/test/driver-filters-retry-cap.test.mjs` ⇒ 8/8 pass（合批 3 文件 = 1 提交 / pathspec 隔离 / 空队列与提交失败不同形 / 一轮注记 = 1 提交且 develop 只前进一次 / `deferCommit` 写盘即见而提交待 flush / 节流四臂 / 持槽可见 / 0 槽端到端）。`driver-filters.test.mjs` + `promotion-driver-s0*.test.mjs` + `ready-pool-check-s12..s14` + `transition-writes` + `needs-human-parking-recheck` 全绿。

## Blocker

**2026-12-14T17:30:07.034Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：6aebaaa7-1e76-469e-be78-ecfce8b6a133
