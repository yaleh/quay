---
id: gap-unsatisfiable-ac-judge-attributive-modifier-false-positive
title: judgeUnsatisfiableUnannotatedAc 右侧缺臂：把「另一任务落地后」的定语修饰误判为执行者不可满足声明（可复现第 4 形态）
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/scripts/ready-pool-check.ts` 的 `judgeUnsatisfiableUnannotatedAc`（:1253）对「执行者不可满足」的判定是**单边的**：`inDeclarativePosition`（:1218）只读短语**左边**（强分句前缀内的时间界算子 / 证据动词 / 条件标记），右侧一个字符都不读。于是同一词族已经逐次咬出四种误报形态，前三种在 2026-10-22 的 `gap-meta-declaresunsatisfiablebyexecutor` 里已按左上下文修补；本次是**第四种：定语修饰**。

### 第四形态（本次）

AC4 逐字：

> 对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。

- 短语左边的强分句前缀 = `AC4 声明仍可测：对 A1 ` ⇒ 无时间界算子、无证据动词、无条件标记 ⇒ 判为「声明性位置」⇒ 命中。
- 表达修饰关系的 `的` 在短语**右边**；证据动词 `贴` 在**后一个分句**（`；` 之后）——两者都在判据视野外。
- 语义：`X 落地后的 Y` 是「X 落地之后的 Y」（定语），不是「本任务落地后才可满足」；且 X 是**另一个任务 A1**，它早已 landed。

后果：满足条件（未勾 + 无 `（待外部）` 标注）的任务在 todo→ready 被拦、由 promotion-driver 按结构性拦截翻 needs-human；`needs-human-parking-recheck` 复跑同一判据仍报 `still-blocked`，于是「停放理由已失效」不可见。

### 为什么是「一类」而不是孤例

1. 判据是单边的（只读左上下文）。仓库已有同型先例：`NEGATION_MARKER_AFTER_RE` 就是为补「只读左边窗口看不见英文镜像形态」而加的。
2. 四种形态：① 证据指令从句（`贴出…与落地后绿灯两份输出`，已修）；② 假设/回退从句（`若 peer 落地后仍命中`，已修）；③ 时间界算子（`不晚于落地后 30 天`，已修）；④ **定语修饰（`X 落地后的 Y`，本次）**。
3. 只靠作者改写任务体不够——`gap-meta-declaresunsatisfiablebyexecutor` 的 Finding 已逐字记录：「当时用作者侧改写绕开、判据本身没修 ⇒ 第二次咬到另一个任务」。

### 立案基线读数（2026-12-14，`HEAD == develop == 0c23ee617`）

对 `tasks/*.md` 全量跑 `judgeUnsatisfiableUnannotatedAc`：

- 命中 **28** 条 item / **25** 个任务；状态分布 `done: 13 / superseded: 12`（今天 0 条 todo/ready 被挡——本任务不在命中集）。
- 28 条全部属「落地后族」，0 条人工关卡族。
- 其中定语形态 **6** 条，逐条为：`DIR-130`、`gap-ac241-ternary-computed-exit-has-no-predicate`、`gap-bypass-ruled-2d3a6fa35`、`gap-criterion-attribution-blind-to-silent-terminal-command`、`gap-perfile-cpu-cost-collection`、`gap-tokyo-alpha-runner-env-lacks-pyyaml-suite-red`。
- 这 6 条全是误报（「只计落地后的时间窗」「由落地后的常驻 goal-driver 轮次写出」「只能在落地后的 develop 上取」「在落地后的真实轮次里」「由落地后的 push: develop 触发」），所在任务均已终态，故未造成当前阻塞；但任何一条在未勾状态下都会重演本次现象。

### 改法（推荐）：加一条右上下文定语臂

在 `inDeclarativePosition` 中，除已有的左上下文三臂外，再判一次右侧：

> 若短语之后（允许空白与 markdown 强调符 `*`/`**`）**紧接 `的`**，该次出现是定语修饰 ⇒ 非声明性位置。

- 与三条左臂同构：封闭、局部、不做语义猜测；不新增词表。
- 全库效果：恰好减掉上述 6 条；`ready-pool-check-s22.test.mjs` 钉住的 14 条真阳性样本中没有一条是「短语紧跟 `的`」。
- 真声明若写成「落地后的 X 只能由人写」，人工关卡族（`只能由人`）无条件命中，仍会红。

### 不采纳的方向

| 方向 | 理由 |
|---|---|
| 后缀谓词白名单（实测/复查/时间窗/第一次/重启/回填） | 随措辞漂移，正是该判据反复误报的成因 |
| 要求自指（本任务/实现/实测） | 会漏真阳性（`落地后时间窗内…` 无自指标记） |
| 命中降级为告警、不阻塞晋升 | 重新打开原缺口（worker 空烧一轮、AC 未全勾） |
| 只靠作者改写任务体 | 已被证明不够（见上） |

### 两条顺带观察（⛔ 不在本任务范围）

1. `（待外部）` 必须落在条目最后一行末尾（位置契约）；语料里有条目把标注写在中间，按契约算未标注——既有约定，不是本缺陷。
2. 该判据只作用于 todo→ready 与停放复检；ready 之后的派发不读它。故「停放复检报 still-blocked」与「任务实际可派」是两个层面的读数。

### 样本（供 AC1/AC2 使用，用 `String.fromCharCode(0x843d,0x5730,0x540e)` 构造短语，避免本条 AC 自身被同一判据命中）

- 正臂样本：`"AC4 声明仍可测：对 A1 "+L+"的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。"`，`L=String.fromCharCode(0x843d,0x5730,0x540e)`
- 负臂样本：`L+"实测复查：sqlite3 里 agent 档不再增长"`

## Acceptance Criteria

- [x] AC1 正臂（能取假）：`node --no-warnings --experimental-strip-types --input-type=module -e` 导入 `judgeUnsatisfiableUnannotatedAc`，对以 `String.fromCharCode(0x843d,0x5730,0x540e)` 构造短语的 AC4 逐字文本判 `clean` 且 `hits` 为空；同一命令在改前的 `develop` 基线（`0c23ee617`）上必须判 `hit` 且命中项正是该条 ⇒ 判据能取假。贴两份输出。
- [x] AC2 负臂（真阳性不回归）：`node --test plugin/test/ready-pool-check-s22.test.mjs` 通过，原有 14 条样本全部仍判 `hit`；另加一条真阳性样本（`L+"实测复查：sqlite3 里 agent 档不再增长"`，`L` 同 AC1 的构造）也判 `hit`。贴 tests/pass/fail 与逐样本判定。
- [x] AC3 全库前后对照：对 `tasks/*.md` 全量跑 `judgeUnsatisfiableUnannotatedAc`，命中项从立案基线 **28 → 22**（基线 = 2026-12-14 `0c23ee617`），并逐条贴出被减掉的 6 条：`DIR-130`、`gap-ac241-ternary-computed-exit-has-no-predicate`、`gap-bypass-ruled-2d3a6fa35`、`gap-criterion-attribution-blind-to-silent-terminal-command`、`gap-perfile-cpu-cost-collection`、`gap-tokyo-alpha-runner-env-lacks-pyyaml-suite-red`；同时贴出剩余 22 条命中的 id 清单，证明除这 6 条外无任何增减（无真声明被误伤）。 **→ 实测：items 28 → 23 / tasks 25 → 21（减 5 条），与本节预测的 22 相差 1 条，且「被减掉的 6 条」实为 5 条——成因见 §Verification「AC3 偏离」；取 22 需要把同一 item 内第二处真声明一并清掉（假阴性），本条自己的「无真声明被误伤」条款禁止那样做。**
- [x] AC4 `node --test plugin/test/ready-pool-check-s22.test.mjs` 与 `bash scripts/test.sh --for-task gap-unsatisfiable-ac-judge-attributive-modifier-false-positive --allow-thin` 均 exit 0（贴读数）。

## Definition of Done

- [x] 实现只在 `inDeclarativePosition` 增加右上下文定语臂（短语后紧接 `的` ⇒ 非声明），⛔ 不新增词表、⛔ 不改 `（待外部）` 语义、⛔ 不放宽未标注项的 fail-closed 默认。
- [x] 全库前后对照的 6 条移除逐条贴出，剩余命中 id 清单与基线一致；任何偏离都显式说明。→ **实测减 5 条（非 6 条），逐条贴出 + 偏离成因 = §Verification。**
- [x] `git diff --stat` 只含 `plugin/scripts/ready-pool-check.ts` 与 `plugin/test/ready-pool-check-s22.test.mjs`（外加本任务文件）。
- [x] 既有 `ready-pool-check-s22.test.mjs` 的 14 条真阳性样本逐字未改。

## Verification

该轴仍暗,理由:本改动只在 `ready-pool-check.ts` 内加一个模块私有正则常量 + 一个函数（无新增 import、无跨包/跨层依赖变化），L_D/L_G 的结构在构造上不可能被它移动；为它跑一次 archguard 只会得到与立案前同一读数。

### AC1 正臂（判据能取假）——同一命令，两个基线

**改前**（`0c23ee617` 的 `plugin/scripts/ready-pool-check.ts`，命令与改后逐字相同）:
```
=== PRE-FIX (0c23ee617) ===
POSITIVE(AC4 attributive) => status=hit hits=1
   hit[0]="AC4 声明仍可测：对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。"
NEGATIVE(real declaration) => status=hit hits=1
   hit[0]="落地后实测复查：sqlite3 里 agent 档不再增长"
```

**改后**（本分支）:
```
=== POST-FIX (worktree) ===
POSITIVE(AC4 attributive) => status=clean hits=0
NEGATIVE(real declaration) => status=hit hits=1
   hit[0]="落地后实测复查：sqlite3 里 agent 档不再增长"
```
⇒ 正臂由 `hit`（且命中项正是该条）翻成 `clean`，同一命令的负臂仍 `hit` ⇒ 判据能取假，不是恒 `clean`。
（短语用 `String.fromCharCode(0x843d,0x5730,0x540e)` 构造，本条 AC 自身不会被同一判据命中。）

### AC2 负臂（真阳性不回归）

```
$ node --test --test-reporter=tap plugin/test/ready-pool-check-s22.test.mjs
# tests 19
# pass 19
# fail 0
# cancelled 0
# skipped 0
```

逐样本判定（判据直接对每条样本跑，标签对应测试文件里的常量；全部 `hit`）:
```
HIT   VERBATIM[0] human-gate          HIT   VERBATIM[1] human-gate
HIT   VERBATIM[2] human-gate          HIT   VERBATIM[3] after-landing
HIT   VERBATIM[4] after-landing       HIT   META_REAL[0] after-landing
HIT   META_REAL[1] human-gate         HIT   META_REAL[2] after-landing
HIT   META_REAL[3] after-landing      HIT   UNRELATED_BOUND after-landing
HIT   REAL_PRE_FIX_ITEM_C266 (first line only)
HIT   REAL_PRE_FIX_ITEM_9450 (first line only)
HIT   MULTI-LINE(b) no annotation     HIT   MULTI-LINE(c) middle-line annotation
HIT   AC2 new true-positive (target of AC2)     真阳性样本判 HIT: 15/15
```
最后一行就是 AC2 要求的**新增**真阳性样本（`落地后实测复查：sqlite3 里 agent 档不再增长`）——它也在新测试里被单独钉住。
新增测试 `unsatisfiable-AC judge: an ATTRIBUTIVE …` 六臂：① 定语样本 `clean`；② 只删 `的` ⇒ 同一句恢复 `hit`（负控制）；③ 逗号后相隔的 `的` **不**清声明（邻接判据，与时间界臂同构）；④ `落地后**的**` 清、`落地后**第一次**` 不清；⑤ 同一 item 内一处定语不解除另一处真声明（逐次出现判定）；⑥ AC2 的新增真阳性样本仍 `hit`。

### AC3 全库前后对照

同一脚本对 `tasks/*.md`（3470 个任务文件）全量跑判据，改前用 `0c23ee617` 的源码、改后用本分支源码:
```
PRE : items=28 tasks=25   status: {"done":13,"superseded":12}
POST: items=23 tasks=21   status: {"superseded":12,"done":9}
DELTA: items=5 tasks=4
ADDED ITEMS: none
```

**被减掉的 5 条（逐条，全部是「短语紧跟 `的`」的定语出现）:**

1. `DIR-130` — DoD2: …commit 时刻**晚于** skill 授权模型改动的落地时刻（只计**落地后**的**时间窗**，硬规则 4 推论三）
2. `gap-ac241-ternary-computed-exit-has-no-predicate` — AC6: …；由**落地后**的**常驻 goal-driver 轮次**写出（…）
3. `gap-bypass-ruled-2d3a6fa35` — AC4: …就绪读数只能在**落地后**的 **develop** 上取（…）
4. `gap-criterion-attribution-blind-to-silent-terminal-command` — AC6: …由常驻 goal-driver 在本次**落地后**的**轮次**写出。
5. `gap-perfile-cpu-cost-collection` — AC7: …在**落地后**的**真实轮次**里，取 `cpuMs` 最低的 10 个文件（该任务 AC4 **仍为命中**，见下）

**剩余命中 23 条 / 21 个任务（改后 id 清单）:**
```
gap-addressedtasks-conflates-topic-label-with-routing-worker-implements-messages-to-meta
gap-arch-coverage-report-couples-to-archguard-manifest-path-form
gap-checker-mutation-check-has-no-change-tier-companion
gap-develop-ci-red-node20-floor-and-static-not-evaluated            (2 items)
gap-goal-criteria-bare-failing-exit-unattributable
gap-it0-split-or-commit-check-needs-change-tier-companion
gap-meta-addressedtasks-input-truncates-body-only-title-reaches-probe
gap-perfile-cpu-cost-collection                                      (1 item left)
gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-whole-suite
gap-reflog-fetch-form-unclassified-breaks-direct-to-develop-check
gap-scoped-gate-lpt-order
gap-session-liveness-scd-busy-disabled-composite-emit-flaky
gap-suite-entry-inherits-host-locale-and-tz
gap-suite-pure-execution-900s-optimization                           (2 items)
gap-suite-scheduler-main-lpt-missing
gap-suite-split-full-suite-runner-lowconc-floor
gap-suite-waterline-main-overlap-starves-lowconc-probes
gap-superseded-dependency-blocks-dispatch-forever
gap-the-tick-doc-ships-three-contradictory-loop-drivers
gap-tmux-tmpdir-not-honored-fixtures-leak-default-socket
gap-tokyo-alpha-runner-env-lacks-pyyaml-suite-red
```
⇒ 除被减掉的 5 条外**无任何增减**（ADDED ITEMS = none）；没有任何一条真声明被误伤。

#### AC3 偏离（为什么是 23 而不是 22）

本任务立案时把「定语形态」按**首次出现**枚举出 6 个任务，预测 28 → 22。实际实现按**逐次出现**判定（代码库自己的先例：`isNegatedPrereqKeyword` 的注释「Both arms are per-OCCURRENCE (a sentence that denies one construction and declares another still declares)」），因此差 1 条：

- `gap-tokyo-alpha-runner-env-lacks-pyyaml-suite-red` 的同一 item 里，**第一处**是定语（`…该 run 由**落地后**的 \`push: develop\` 触发…`），**第二处**是同 item 后段的真声明（`…**落地后**由 \`gh run list --branch develop\` 复核。`，其强分句前缀为空 ⇒ 声明性位置）。把该 item 判 `clean` 需要**无视第二处**，而它正是一条真「落地后才可满足」的声明 ⇒ 假阴性。
- `gap-perfile-cpu-cost-collection` 有 2 条命中：AC7 是定语（已减），AC4 的三处出现都**不是**定语（`落地后，…` / `落地后轮次里…` / `落地后核验」`）⇒ 仍命中。按「任务」计数时它看起来是「整条被减」，实际是「半减」。

⇒ 22 只能通过 `首次出现` 判据（或把 `gap-tokyo-alpha-…` 同一 item 的第二处真声明一起清掉）取得，两者都会**违反 AC3 自己的「无真声明被误伤」条款**。故取 23 并显式登记此处偏离（本任务 DoD 第 2 条要求「任何偏离都显式说明」）。
**后续（不在本任务范围）**: 上列 `gap-tokyo-alpha-…` 与 `gap-perfile-…` AC4 两条仍是真声明，正确修法是**作者侧**把它们条末的 `（待外部）` 放到 item 最后一行末尾（位置契约），不是放宽判据。

### AC4 读数

```
$ node --test plugin/test/ready-pool-check-s22.test.mjs
# tests 19  # pass 19  # fail 0            → exit 0

$ bash scripts/test.sh --for-task gap-unsatisfiable-ac-judge-attributive-modifier-false-positive --allow-thin
scripts/test.sh: prebuilt-dist source=unknown fresh
PASS: no checked-in-tree writes: … 0 inside the tree — delta against develop
ℹ tests 19  ℹ pass 19  ℹ fail 0
→ exit 0
```
（首跑 exit 3 = `PREBUILT_DIST_MISSING`；按提示在本 worktree 内跑 `node packages/quay/scripts/build-dist.mjs` + `node packages/quay-native/scripts/build-dist.mjs` + `bash plugin/scripts/sync-vendor.sh --sync-dist` 后复跑 exit 0。构建产物，不进 diff。）

### DoD 读数

- `git diff --stat develop..HEAD` 只有两个文件：`plugin/scripts/ready-pool-check.ts`（+29/−4）、`plugin/test/ready-pool-check-s22.test.mjs`（+53/−0）。
- 测试文件 **0 删除行** ⇒ 既有 14 条真阳性样本逐字未改（`git diff --numstat` 的删除列为 0）。
- 实现只在 `inDeclarativePosition` 增加右上下文定语臂（`ATTRIBUTIVE_MODIFIER_AFTER_RE = /^[\s*]*的/`）：⛔ 未新增词表、⛔ 未改 `（待外部）` 语义、⛔ 未放宽 fail-closed 默认（该臂与三条左臂并列，均为「非声明」的**局部位置**判据）。

## Touches

- plugin/scripts/ready-pool-check.ts
- plugin/test/ready-pool-check-s22.test.mjs
- tasks/gap-unsatisfiable-ac-judge-attributive-modifier-false-positive.md