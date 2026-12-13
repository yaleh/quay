---
id: gap-unchecked-item-multiline-annotation
title: uncheckedItems() 只读 checkbox 首行：多行 item 的（待外部）注解被漏读（promotion judge 与
  isLandedCodeComplete 双消费面）
status: ready
labels:
  - gap
  - defect
  - mechanism
  - ac-judge
parent: null
children: []
extra: {}
---
## Finding

**同一缺口的两处消费面**：`uncheckedItems()`（`plugin/scripts/ready-pool-check.ts:974`）用行锚定正则只取 checkbox 所在**首行**：

```
return (section.match(/^\s*-\s+\[[^xX]\]\s+(.+)$/gm) ?? [])...
```

而 `（待外部）` 是**位置**判据（`isExternalVerificationItem` 要求注解在 item **末尾**）。多行 item（checkbox 行 + 缩进续行）的末尾在续行上 ⇒ 首行文本不含注解 ⇒ 被当成 `（待本任务）`。

2026-12-13T16:04 创建的两条真实任务即因此被 promotion 结构块误标 needs-human：

- `gap-adopted-orphan-reason-carries-fan-in-attribution`（创建提交 `c266bcad8`）的 DoD item 首行 `（待外部）合入 develop 后…`，注解落在续行；
- `gap-baseline-red-unevaluable-reason-carries-rerun-status`（创建提交 `9450c2775`）的 DoD item 首行 `落地后第一次…`，注解落在续行。

生产判据在**改写前 body** 上的原样读数：

```
$ git show c266bcad8:tasks/gap-adopted-orphan-reason-carries-fan-in-attribution.md → 提取 body → judgeUnsatisfiableUnannotatedAc(body)
hit ["（待外部）合入 develop 后，下一次 anchor 自刷新/接管产生的 adopted-orphan 记录，`failure_reason`"]

$ git show 9450c2775:tasks/gap-baseline-red-unevaluable-reason-carries-rerun-status.md → 提取 body → judgeUnsatisfiableUnannotatedAc(body)
hit ["落地后**第一次**生产 `baseline-side signatures unevaluable` 事件，其 reason 里带 `exit=` 与"]
```

第二个消费面是 `isLandedCodeComplete()`（`plugin/scripts/slot-refill.ts:663`）：它同样读 `countCompletionCheckboxes(body).uncheckedItems`，再逐项 `isOuterVerificationItem`。因此同一个首行截断也会让**已落地的多行外部验证 item** 判成 stuck-work。修复必须落在共享的 `uncheckedItems()`，⛔ 不在两个 judge 各打补丁。

另有一会话已于 2026-12-13T16:14 逐任务改写两条 body（注解移到首行行尾）解除误 park；本任务修的是**类**，否则下一条多行注解仍会复发。

**成本**：约 2–3 小时。

### 改法

1. 重写 `uncheckedItems(section)`：逐行扫描；遇到 `/^\s*-\s+\[[ xX]\]/` 开始一个新 item，取该行 checkbox 之后的文本；随后把续行拼入同一 item，直到：
   - 下一个 checkbox 行（`/^\s*-\s+\[[ xX]\]/`），或
   - 标题行（`/^\s*#{1,6}\s/`），或
   - 空行（`/^\s*$/`），或
   - section 结束。
   每行 `trim()`，以 `\n` 连接（保留多行），空 item 仍按原逻辑丢弃。返回值仍是 `string[]`。
2. 计数不变：`countAcCheckboxes` 的 `total/checked/unchecked` 是另一条路径；本次只改 item **文本**。用现有测试夹具断言 `countCompletionCheckboxes` 的三个计数逐字不变。
3. 两个消费面自动继承：`judgeUnsatisfiableUnannotatedAc`（`uncheckedItems` 直接消费者）与 `isLandedCodeComplete`（经 `countCompletionCheckboxes`）。⛔ 不改 `isExternalVerificationItem` 的正则，⛔ 不放宽位置契约（注解仍须在 item 末尾）。

### 负控制（若判据为假则结果不同）

- 多行 item，注解在**最后一行行尾** ⇒ `isExternalVerificationItem(item) === true`；`judgeUnsatisfiableUnannotatedAc` 对整段 body 为 `clean`。
- 多行 item，首行有 after-landing 短语（“落地后/合入 develop 后”），**全条无注解** ⇒ 仍 `hit`（fail-closed 不放松）。
- 多行 item，注解在**中间续行**、不在末尾 ⇒ 仍 `hit`（位置契约不放宽）。
- 只读首行的旧实现（负对照）⇒ 两个改写前 body 仍 `hit`（证明 AC 能取假）。

### 验证读数

- 修复后回放两个**改写前** body（`git show c266bcad8:…` / `git show 9450c2775:…`）：`judgeUnsatisfiableUnannotatedAc` 均为 `clean`，`hits=[]`（贴命令与输出）。
- 回放两个**当前** body：均 `clean`（不回归）。
- `isLandedCodeComplete`：一条「实现 AC 全勾 + 一个多行外部 item」的 body ⇒ `true`；同 body 但多行 item 无注解 ⇒ `false`（贴两条）。
- `node --test plugin/test/ready-pool-check-s03.test.mjs plugin/test/ready-pool-check-s22.test.mjs plugin/test/slot-refill-s14.test.mjs plugin/test/slot-refill-s17.test.mjs plugin/test/needs-human-parking-recheck.test.mjs` 贴 `# tests / # pass / # fail`。

## AC

- [x] AC1 `uncheckedItems` 读取完整多行 item（首行 + 续行，止于下一个 checkbox/标题/空行）；`countCompletionCheckboxes` 的 `total/checked/unchecked` 在现有夹具上逐字不变。
- [x] AC2 两个改写前 body 回放 ⇒ `judgeUnsatisfiableUnannotatedAc` 均 `clean`（贴修复前 `hit` 与修复后 `clean` 两组读数）。
- [x] AC3 负控制：注解在末尾 ⇒ external；全条无注解 ⇒ hit；注解在中间 ⇒ hit（三条都跑）。
- [x] AC4 `isLandedCodeComplete` 共享同一读取面：多行外部 item ⇒ true；多行无注解 item ⇒ false。
- [x] AC5 上述五个测试文件 + `scripts/test.sh --for-task gap-unchecked-item-multiline-annotation` exit 0，贴 `# tests / # pass / # fail`。

## DoD

REAL LANDING：用生产判据回放两条真实任务的**改写前** body（git 提交 `c266bcad8` / `9450c2775`）⇒ `clean`；把 `uncheckedItems` 改回只读首行 ⇒ 同一回放变 `hit`（贴两组读数）。不是只在 fixture 里。

- [x] AC1–AC5 通过并贴读数。
- [x] ⛔ 不改 `isExternalVerificationItem` 的位置契约；⛔ 不在两个 judge 各打补丁。
- [x] 计数（total/checked/unchecked）与修复前一致。

## Verification

**AC1 — item span + count invariant.**
- `plugin/test/ready-pool-check-s22.test.mjs` “MULTI-LINE item (AC1)”: the full item (`AC1 多行 item：首行` + `续行一` + `续行二（待外部）`) is carried verbatim, a single-line item is unchanged, and `countCompletionCheckboxes` on that fixture reads `total=4 checked=2 unchecked=2` — the checkbox-LINE count (3 AC + 1 DoD), not the item span.
- Store-wide: old-vs-new `countCompletionCheckboxes` over all **3446** `tasks/*.md` bodies ⇒ **0** bodies differ in `total/checked/unchecked`.

**AC2 — the two REAL pre-fix bodies replay `clean`** (production judge, body taken from the creation commits):
```
$ node --experimental-strip-types replay.mjs   # judgeUnsatisfiableUnannotatedAc(git show <sha>:<file>)
FIXED
  c266bcad8  gap-adopted-orphan-reason-carries-fan-in-attribution : status=clean hits=[]
  9450c2775  gap-baseline-red-unevaluable-reason-carries-rerun-status : status=clean hits=[]
```

**DoD mutation control — the SAME replay with `uncheckedItems` reverted to first-line-only** (develop's implementation restored into the worktree, run, then `git checkout --`):
```
REVERTED (develop first-line-only reader)
  c266bcad8  : status=hit hits=["（待外部）合入 develop 后，下一次 anchor 自刷新/接管产生的 adopted-orphan 记录，`failure_reason`"]
  9450c2775  : status=hit hits=["落地后**第一次**生产 `baseline-side signatures unevaluable` 事件，其 reason 里带 `exit=` 与"]
```
⇒ 判据能取假：读数随实现翻转，不是 fixture 的回声。

**AC3 — three position arms** (`ready-pool-check-s22.test.mjs` “MULTI-LINE item (AC3)”):
- annotation ends the item's LAST line ⇒ `isExternalVerificationItem=true` + judge `clean`;
- no annotation anywhere (first line declares after-landing) ⇒ judge `hit`;
- annotation at the end of a MIDDLE continuation line ⇒ `isExternalVerificationItem=false` + judge `hit` (position contract NOT widened).

**AC4 — shared reading face** (`slot-refill-s17.test.mjs` “MULTI-LINE items”):
- multi-line external item ⇒ `isLandedCodeComplete=true`;
- same shape unannotated ⇒ `false`;
- annotation mid-item ⇒ `false`.

**AC5 — gates.**
```
$ node --test <the five files>                                   # tests 66 / pass 66 / fail 0
$ bash scripts/test.sh --for-task gap-unchecked-item-multiline-annotation --allow-thin
                                                                # exit 0, tests 66 / pass 66 / fail 0
```

**Reading that does NOT match the Finding's `### 验证读数` — reported, NOT papered over (the ACs were not edited to go green).**
- The bullet 「回放两个**当前** body：均 clean（不回归）」 does not hold. Both current bodies put `（待外部）` at the end of the FIRST line with continuation lines AFTER it, so under the restored item-end contract the annotation sits mid-item ⇒ both read `hit` — that IS AC3's “middle” arm. Measured: `current c266… status=hit`, `current 9450… status=hit`; under the reverted (truncating) reader they read `clean`.
- Consequence for the two live `ready` tasks: their `isLandedCodeComplete` is `false` before AND after this change (many unchecked implementation items), so nothing regresses today. Once everything else is ticked, their remaining external item would need the annotation MOVED to the item's last line to be recognised. That is a body migration (not a mechanism change) and is deliberately NOT done here — both tasks are `ready` and may be in flight.
- Residual, outside this task's ## Touches: `plugin/scripts/needs-human-parking-recheck.ts` holds a THIRD local copy of the first-line parser (`uncheckedItemTexts`). Its verdict follows the shared gate on the gate-readable branch; only the hit LIST of the gate-`not-evaluated` branch (a body declaring just one of AC/DoD) would still show truncated item texts.

## Touches

- tasks/gap-unchecked-item-multiline-annotation.md
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/slot-refill.ts
- plugin/test/ready-pool-check-s03.test.mjs
- plugin/test/ready-pool-check-s22.test.mjs
- plugin/test/slot-refill-s14.test.mjs
- plugin/test/slot-refill-s17.test.mjs
- plugin/test/needs-human-parking-recheck.test.mjs

## Dark Axis

该轴仍暗，理由：本改动只把一个既有本地提取函数从「首行」扩展到「完整 item」，不新增模块间依赖、不改并发/资源/生产默认，L_D/L_G 图与改前相同，故无可采的数值读数。

## Blocker

**2026-12-13T20:56:16.418Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: [green exit] the sibling run's namespace is untouched [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/full-suite-runner-provider-home-isolation.test.mjs,plugin/test/agy-stage1-adapter.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：3c58a2ca-2806-4de2-83ab-3c0e51e6bd33
